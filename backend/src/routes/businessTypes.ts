import { Router, Request, Response } from 'express';
import { db } from '../models/db';

const router = Router();

// List all business types
router.get('/', async (_req: Request, res: Response) => {
  const types = await db.listBusinessTypes();
  res.json(types);
});

// Get a single business type
router.get('/:id', async (req: Request, res: Response) => {
  const bt = await db.getBusinessType(req.params.id);
  if (!bt) return res.status(404).json({ error: 'Not found' });
  res.json(bt);
});

// Create or update a business type
router.put('/:slug', async (req: Request, res: Response) => {
  const { name, qualifying_questions } = req.body as {
    name: string;
    qualifying_questions: Array<{ key: string; prompt: string }>;
  };
  if (!name) return res.status(400).json({ error: 'name is required' });
  const bt = await db.upsertBusinessType({
    slug: req.params.slug,
    name,
    qualifying_questions: qualifying_questions ?? [],
  });
  res.json(bt);
});

export default router;
