import { Router, Request, Response } from 'express';
import twilio from 'twilio';
import { agentEngine } from '../services/agentEngine';
import { db } from '../models/db';
import { twilioVoiceService } from '../services/twilioVoiceService';

const router = Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Resolve channelId + agentId for an inbound number (phone or WhatsApp) */
async function resolveChannel(
  type: 'whatsapp' | 'voice_inbound',
  toNumber: string
): Promise<{ channelId: string; agentId: string } | null> {
  // Find channel by matching config.phone_number to the Twilio number called
  const { rows } = await (await import('../models/db')).pool.query(
    `SELECT c.id AS channel_id, c.agent_id
     FROM channels c
     WHERE c.type = $1 AND c.config->>'phone_number' = $2
     LIMIT 1`,
    [type, toNumber]
  );
  if (!rows.length) return null;
  return { channelId: rows[0].channel_id, agentId: rows[0].agent_id };
}

// ─── Twilio Voice — Inbound ───────────────────────────────────────────────────

/**
 * POST /webhooks/twilio/voice/inbound
 * Called by Twilio when an inbound call arrives.
 */
router.post('/twilio/voice/inbound', async (req: Request, res: Response) => {
  const twiml = new twilio.twiml.VoiceResponse();
  const callSid: string = req.body.CallSid;
  const calledNumber: string = req.body.Called ?? req.body.To;

  const channel = await resolveChannel('voice_inbound', calledNumber);
  if (!channel) {
    twiml.say('Sorry, this line is not configured. Please try again later.');
    return res.type('text/xml').send(twiml.toString());
  }

  const gather = twiml.gather({
    input: ['speech'],
    speechTimeout: 'auto',
    action: `/webhooks/twilio/voice/respond?callSid=${callSid}&agentId=${channel.agentId}&channelId=${channel.channelId}`,
    method: 'POST',
  });
  gather.say('Hello! How can I assist you today?');

  // If caller does not speak, re-prompt
  twiml.redirect(`/webhooks/twilio/voice/inbound`);
  res.type('text/xml').send(twiml.toString());
});

/**
 * POST /webhooks/twilio/voice/respond
 * Called after the caller speaks; runs the agent and reads the reply.
 */
router.post('/twilio/voice/respond', async (req: Request, res: Response) => {
  const speechResult: string = req.body.SpeechResult ?? '';
  const callSid: string = req.query.callSid as string ?? req.body.CallSid;
  const agentId: string = req.query.agentId as string;
  const channelId: string = req.query.channelId as string;
  const callerNumber: string = req.body.From;

  const twiml = new twilio.twiml.VoiceResponse();

  if (!speechResult.trim()) {
    const gather = twiml.gather({
      input: ['speech'],
      speechTimeout: 'auto',
      action: `/webhooks/twilio/voice/respond?callSid=${callSid}&agentId=${agentId}&channelId=${channelId}`,
      method: 'POST',
    });
    gather.say("I didn't catch that. Could you please repeat?");
    return res.type('text/xml').send(twiml.toString());
  }

  try {
    const reply = await agentEngine.handleMessage({
      channelType: 'voice_inbound',
      externalId: callSid,
      userMessage: speechResult,
      fromPhone: callerNumber,
      agentId,
      channelId,
    });

    const gather = twiml.gather({
      input: ['speech'],
      speechTimeout: 'auto',
      action: `/webhooks/twilio/voice/respond?callSid=${callSid}&agentId=${agentId}&channelId=${channelId}`,
      method: 'POST',
    });
    gather.say(reply.text);
    // Hang up gracefully if the reply signals end of conversation
    if (/goodbye|have a great day|take care/i.test(reply.text)) {
      twiml.hangup();
    }
  } catch (err) {
    console.error('[voice/respond]', err);
    twiml.say('I am having trouble processing your request. Please try again later.');
    twiml.hangup();
  }

  res.type('text/xml').send(twiml.toString());
});

// ─── Twilio Voice — Outbound ──────────────────────────────────────────────────

/**
 * POST /webhooks/twilio/voice/outbound-start
 * Called by Twilio when the outbound call connects; delivers the opening script.
 */
router.post('/twilio/voice/outbound-start', async (req: Request, res: Response) => {
  const agentId = req.query.agentId as string;
  const callSid: string = req.body.CallSid;
  const calledNumber: string = req.body.To;

  const twiml = new twilio.twiml.VoiceResponse();

  try {
    const opening = await agentEngine.getOpeningScript(agentId);
    const gather = twiml.gather({
      input: ['speech'],
      speechTimeout: 'auto',
      action: `/webhooks/twilio/voice/respond?callSid=${callSid}&agentId=${agentId}&channelId=`,
      method: 'POST',
    });
    gather.say(opening);
  } catch (err) {
    console.error('[voice/outbound-start]', err);
    twiml.say('Hello! Thank you for taking our call. We will be in touch soon. Goodbye.');
    twiml.hangup();
  }

  res.type('text/xml').send(twiml.toString());
});

/**
 * POST /webhooks/twilio/voice/status
 * Receives call status callbacks for logging.
 */
router.post('/twilio/voice/status', (req: Request, res: Response) => {
  console.log('[voice/status]', req.body.CallSid, req.body.CallStatus);
  res.sendStatus(204);
});

// ─── WhatsApp (via Twilio) ────────────────────────────────────────────────────

/**
 * POST /webhooks/twilio/whatsapp/inbound
 * Called by Twilio when a WhatsApp message arrives.
 */
router.post('/twilio/whatsapp/inbound', async (req: Request, res: Response) => {
  const from: string = req.body.From;             // "whatsapp:+1234567890"
  const body: string = req.body.Body ?? '';
  const toNumber: string = (req.body.To ?? '').replace('whatsapp:', '');

  const twiml = new twilio.twiml.MessagingResponse();

  const channel = await resolveChannel('whatsapp', toNumber);
  if (!channel) {
    twiml.message('This number is not configured yet. Please contact support.');
    return res.type('text/xml').send(twiml.toString());
  }

  try {
    const reply = await agentEngine.handleMessage({
      channelType: 'whatsapp',
      externalId: from,
      userMessage: body,
      fromPhone: from.replace('whatsapp:', ''),
      agentId: channel.agentId,
      channelId: channel.channelId,
    });
    twiml.message(reply.text);
  } catch (err) {
    console.error('[whatsapp/inbound]', err);
    twiml.message('Sorry, I could not process your message. Please try again.');
  }

  res.type('text/xml').send(twiml.toString());
});

export default router;
