import { Router, Request, Response } from 'express';
import { db } from '../models/db';
import { agentEngine } from '../services/agentEngine';
import { followUpService } from '../services/followUpService';

const router = Router();

// List all conversations
router.get('/', async (req: Request, res: Response) => {
  const { status, agentId } = req.query;
  const conversations = await db.listConversations({
    status: status as string | undefined,
    agentId: agentId as string | undefined,
  });
  res.json(conversations);
});

// Get a single conversation with full message history and follow-ups
router.get('/:id', async (req: Request, res: Response) => {
  const conv = await db.getConversationWithHistory(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Not found' });

  const followUps = await db.listFollowUps(req.params.id);
  const contact = conv.contact_id ? await db.getContact(conv.contact_id) : null;

  res.json({ ...conv, followUps, contact });
});

// Send a manual follow-up (owner-initiated)
router.post('/:id/followup', async (req: Request, res: Response) => {
  const { channel, message } = req.body as {
    channel: 'whatsapp' | 'email' | 'call';
    message: string;
  };
  if (!channel) return res.status(400).json({ error: 'channel is required' });

  try {
    await followUpService.sendManual(req.params.id, channel, message ?? '');
    res.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// Get AI-suggested follow-up message for a specific channel
router.get('/:id/followup/suggest', async (req: Request, res: Response) => {
  const channel = req.query.channel as 'email' | 'whatsapp' | 'call';
  if (!channel) return res.status(400).json({ error: 'channel query param required' });

  const suggestion = await agentEngine.suggestFollowUp(req.params.id, channel);
  res.json({ suggestion });
});

// Cancel a pending follow-up
router.patch('/:id/followup/:followUpId/cancel', async (req: Request, res: Response) => {
  const followUp = await db.getFollowUp(req.params.followUpId);
  if (!followUp || followUp.conversation_id !== req.params.id) {
    return res.status(404).json({ error: 'Follow-up not found' });
  }
  if (followUp.status !== 'pending') {
    return res.status(409).json({ error: 'Follow-up is not pending' });
  }
  await db.updateFollowUp(followUp.id, { status: 'failed' });
  res.json({ ok: true });
});

// Update a pending follow-up message or time
router.patch('/:id/followup/:followUpId', async (req: Request, res: Response) => {
  const { content, scheduled_at } = req.body as { content?: string; scheduled_at?: string };
  const updated = await db.updateFollowUp(req.params.followUpId, {
    content,
    scheduled_at: scheduled_at ? new Date(scheduled_at) : undefined,
  });
  res.json(updated);
});

export default router;
