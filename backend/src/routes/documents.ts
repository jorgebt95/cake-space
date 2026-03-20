import { Router, Request, Response } from 'express';
import multer from 'multer';
import { db } from '../models/db';
import { ragService } from '../services/ragService';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * POST /api/agents/:agentId/documents
 * Upload a document (txt, pdf text) and index it for RAG.
 * For production, add S3 upload before indexing.
 */
router.post('/agents/:agentId/documents', upload.single('file'), async (req: Request, res: Response) => {
  const { agentId } = req.params;

  if (!req.file) return res.status(400).json({ error: 'file is required' });

  const filename = req.file.originalname;
  const text = req.file.buffer.toString('utf8');
  const s3Key = `${agentId}/${Date.now()}-${filename}`; // placeholder — replace with real S3 upload

  const doc = await db.createDocument(agentId, filename, s3Key);

  // Index asynchronously so the response is immediate
  ragService.indexDocument(agentId, doc.id, text).catch(err =>
    console.error('[documents] indexDocument failed:', err)
  );

  res.status(202).json({ id: doc.id, filename, status: 'indexing' });
});

export default router;
