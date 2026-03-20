import { Router, Request, Response } from 'express';
import { db } from '../models/db';

const router = Router();

// Create a channel for an agent
router.post('/', async (req: Request, res: Response) => {
  const { agent_id, type, config } = req.body as {
    agent_id: string;
    type: 'whatsapp' | 'voice_inbound' | 'voice_outbound';
    config?: Record<string, unknown>;
  };
  if (!agent_id || !type) {
    return res.status(400).json({ error: 'agent_id and type are required' });
  }
  const channel = await db.createChannel({ agent_id, type, config: config ?? {} });
  res.status(201).json(channel);
});

// Get a channel
router.get('/:id', async (req: Request, res: Response) => {
  const channel = await db.getChannel(req.params.id);
  if (!channel) return res.status(404).json({ error: 'Channel not found' });
  res.json(channel);
});

// Delete a channel
router.delete('/:id', async (req: Request, res: Response) => {
  await db.deleteChannel(req.params.id);
  res.sendStatus(204);
});

export default router;
