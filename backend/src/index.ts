import 'dotenv/config';
import express from 'express';
import cors from 'cors';

import webhooksRouter from './routes/webhooks';
import agentsRouter from './routes/agents';
import channelsRouter from './routes/channels';
import documentsRouter from './routes/documents';
import campaignsRouter from './routes/campaigns';
import businessTypesRouter from './routes/businessTypes';
import conversationsRouter from './routes/conversations';
import { startWorkers } from './services/queueService';

const app = express();

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(cors());
// Twilio sends webhooks as URL-encoded form data
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────────────────

// Twilio/WhatsApp webhooks (no auth — secured by Twilio signature validation in prod)
app.use('/webhooks', webhooksRouter);

// Admin REST API
app.use('/api/agents', agentsRouter);
app.use('/api/channels', channelsRouter);
app.use('/api/documents', documentsRouter); // POST /api/agents/:agentId/documents is inside
app.use('/api/campaigns', campaignsRouter);
app.use('/api/business-types', businessTypesRouter);
app.use('/api/conversations', conversationsRouter);

// Health check
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ─── Error handler ────────────────────────────────────────────────────────────

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = Number(process.env.PORT ?? 3000);

app.listen(PORT, () => {
  console.log(`[server] Listening on port ${PORT}`);
  startWorkers();
  console.log('[queue] Follow-up worker started');
});

export default app;
