import { Router, Request, Response } from 'express';
import { db } from '../models/db';
import { twilioVoiceService } from '../services/twilioVoiceService';

const router = Router();

// List campaigns (optionally filtered by agentId)
router.get('/', async (req: Request, res: Response) => {
  const { agentId } = req.query;
  const campaigns = await db.listCampaigns(agentId as string | undefined);
  res.json(campaigns);
});

// Create and launch a campaign
router.post('/', async (req: Request, res: Response) => {
  const { agent_id, prospect_list, scheduled_at } = req.body as {
    agent_id: string;
    prospect_list: string[];
    scheduled_at?: string;
  };
  if (!agent_id || !prospect_list?.length) {
    return res.status(400).json({ error: 'agent_id and prospect_list are required' });
  }

  const scheduledAt = scheduled_at ? new Date(scheduled_at) : new Date();
  const campaign = await db.createCampaign(agent_id, prospect_list, scheduledAt);

  // For immediate campaigns, kick off calls now; for scheduled ones a cron would handle it
  if (scheduledAt <= new Date()) {
    setImmediate(async () => {
      for (const phone of prospect_list) {
        try {
          await twilioVoiceService.makeOutboundCall(phone, agent_id);
          await new Promise(r => setTimeout(r, 2000)); // 2s between calls to avoid flooding
        } catch (err) {
          console.error(`[campaign] Failed to call ${phone}:`, err);
        }
      }
    });
  }

  res.status(201).json(campaign);
});

export default router;
