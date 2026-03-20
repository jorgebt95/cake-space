import { Router, Request, Response } from 'express';
import { db } from '../models/db';

const router = Router();

// List all agents
router.get('/', async (_req: Request, res: Response) => {
  const agents = await db.listAgents();
  res.json(agents);
});

// Get single agent
router.get('/:id', async (req: Request, res: Response) => {
  const agent = await db.getAgent(req.params.id);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  res.json(agent);
});

// Create agent
router.post('/', async (req: Request, res: Response) => {
  const { name, business_type_id, system_prompt, model } = req.body as {
    name: string;
    business_type_id: string;
    system_prompt?: string;
    model?: string;
  };
  if (!name || !business_type_id) {
    return res.status(400).json({ error: 'name and business_type_id are required' });
  }
  const agent = await db.createAgent({
    name,
    business_type_id,
    system_prompt: system_prompt ?? '',
    model: model ?? 'claude-sonnet-4-6',
  });
  res.status(201).json(agent);
});

// Update agent
router.patch('/:id', async (req: Request, res: Response) => {
  const agent = await db.updateAgent(req.params.id, req.body);
  res.json(agent);
});

// Delete agent
router.delete('/:id', async (req: Request, res: Response) => {
  await db.deleteAgent(req.params.id);
  res.sendStatus(204);
});

// List channels for an agent
router.get('/:id/channels', async (req: Request, res: Response) => {
  const channels = await db.listChannelsByAgent(req.params.id);
  res.json(channels);
});

// List documents for an agent
router.get('/:id/documents', async (req: Request, res: Response) => {
  const docs = await db.listDocuments(req.params.id);
  res.json(docs);
});

export default router;
