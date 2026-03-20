import Anthropic from '@anthropic-ai/sdk';
import { db } from '../models/db';
import { qualificationService } from './qualificationService';
import { emailService } from './emailService';
import { followUpQueue } from './queueService';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Lazy-import to avoid circular dependency (agentEngine ↔ followUpService)
async function sendWhatsAppMessage(to: string, body: string) {
  const { whatsappService } = await import('./whatsappService');
  return whatsappService.send(to, body);
}
async function makeOutboundCall(toNumber: string, agentId: string) {
  const { twilioVoiceService } = await import('./twilioVoiceService');
  return twilioVoiceService.makeOutboundCall(toNumber, agentId);
}

export const followUpService = {
  /**
   * After every agent reply, ask Claude whether a follow-up should be scheduled
   * and on which channel. If yes, schedule a BullMQ job.
   */
  async scheduleIfNeeded(conversationId: string): Promise<void> {
    const conv = await db.getConversationWithHistory(conversationId);
    const contact = await db.getContact(conv.contact_id);

    // Need at least 2 turns to make a meaningful decision
    if (conv.messages.length < 2) return;

    // Don't double-schedule if there's already a pending follow-up
    const existingPending = (await db.listFollowUps(conversationId)).filter(
      f => f.status === 'pending'
    );
    if (existingPending.length > 0) return;

    const qualCtx = await qualificationService.buildContextString(conversationId);
    const lastMessages = conv.messages
      .slice(-8)
      .map(m => `${m.role}: ${m.content}`)
      .join('\n');

    const availableChannels = [
      contact.phone ? 'whatsapp' : null,
      contact.phone ? 'call' : null,
      contact.email ? 'email' : null,
    ]
      .filter(Boolean)
      .join(', ');

    const decision = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 300,
      system: `You are a follow-up strategist. Analyze a customer conversation and decide if and how to follow up.
Return ONLY valid JSON with this exact shape:
{
  "should_follow_up": boolean,
  "channel": "whatsapp" | "email" | "call" | null,
  "delay_hours": number,
  "reason": string,
  "message_draft": string
}

Channel selection rules:
- Prefer the channel the client explicitly mentioned they prefer
- If the client seems hesitant or needs persuasion → "call" (most personal)
- If the client asked for information in writing → "whatsapp"
- If the client provided their email or asked for a formal proposal → "email"
- Only suggest channels from the available list
- Set delay_hours between 2 and 48 based on urgency (lower = more urgent)
- If the conversation is complete and the client seems satisfied, set should_follow_up to false`,
      messages: [
        {
          role: 'user',
          content: [
            `Available channels: ${availableChannels || 'none'}`,
            qualCtx ? `Customer profile: ${qualCtx}` : '',
            `Conversation:\n${lastMessages}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
    });

    const raw = decision.content[0].type === 'text' ? decision.content[0].text : '{}';
    let result: {
      should_follow_up: boolean;
      channel: 'whatsapp' | 'email' | 'call' | null;
      delay_hours: number;
      reason: string;
      message_draft: string;
    };

    try {
      result = JSON.parse(raw.replace(/```json|```/g, '').trim());
    } catch {
      console.warn('followUpService: Could not parse Claude decision JSON:', raw);
      return;
    }

    if (!result.should_follow_up || !result.channel) return;

    // Persist inferred preferred channel on contact
    if (result.channel !== contact.preferred_channel) {
      await db.updateContact(conv.contact_id, { preferred_channel: result.channel });
    }

    const scheduledAt = new Date(Date.now() + result.delay_hours * 3_600_000);
    const followUp = await db.createFollowUp({
      conversation_id: conversationId,
      channel: result.channel,
      status: 'pending',
      content: result.message_draft,
      scheduled_at: scheduledAt,
      created_by: 'agent',
    });

    await followUpQueue.add(
      'send-followup',
      { followUpId: followUp.id },
      { delay: result.delay_hours * 3_600_000, jobId: followUp.id }
    );

    console.log(
      `[followUp] Scheduled ${result.channel} follow-up for conversation ${conversationId} in ${result.delay_hours}h`
    );
  },

  /**
   * Send a follow-up. Called by the BullMQ worker.
   */
  async sendFollowUp(followUpId: string): Promise<void> {
    const followUp = await db.getFollowUp(followUpId);
    if (followUp.status !== 'pending') return; // cancelled or already sent

    const conv = await db.getConversation(followUp.conversation_id);
    const contact = await db.getContact(conv.contact_id);

    try {
      switch (followUp.channel) {
        case 'whatsapp':
          if (!contact.phone) throw new Error('No phone number for WhatsApp follow-up');
          await sendWhatsAppMessage(contact.phone, followUp.content);
          break;
        case 'email':
          if (!contact.email) throw new Error('No email for email follow-up');
          await emailService.send({ to: contact.email, body: followUp.content });
          break;
        case 'call':
          if (!contact.phone) throw new Error('No phone number for call follow-up');
          await makeOutboundCall(contact.phone, conv.agent_id);
          break;
      }
      await db.updateFollowUp(followUpId, { status: 'sent', sent_at: new Date() });
      console.log(`[followUp] Sent ${followUp.channel} follow-up ${followUpId}`);
    } catch (err) {
      await db.updateFollowUp(followUpId, { status: 'failed' });
      console.error(`[followUp] Failed ${followUpId}:`, err);
    }
  },

  /**
   * Send an immediate manual follow-up triggered by the owner.
   */
  async sendManual(
    conversationId: string,
    channel: 'whatsapp' | 'email' | 'call',
    message: string
  ): Promise<void> {
    const conv = await db.getConversation(conversationId);
    const contact = await db.getContact(conv.contact_id);

    const followUp = await db.createFollowUp({
      conversation_id: conversationId,
      channel,
      status: 'pending',
      content: message,
      scheduled_at: new Date(),
      created_by: 'owner',
    });

    switch (channel) {
      case 'whatsapp':
        if (!contact.phone) throw new Error('No phone number');
        await sendWhatsAppMessage(contact.phone, message);
        break;
      case 'email':
        if (!contact.email) throw new Error('No email address');
        await emailService.send({ to: contact.email, body: message });
        break;
      case 'call':
        if (!contact.phone) throw new Error('No phone number');
        await makeOutboundCall(contact.phone, conv.agent_id);
        break;
    }

    await db.updateFollowUp(followUp.id, { status: 'sent', sent_at: new Date() });
  },
};
