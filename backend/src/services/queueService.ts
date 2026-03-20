import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

export const followUpQueue = new Queue('follow-ups', { connection });

export function startWorkers() {
  const worker = new Worker(
    'follow-ups',
    async job => {
      if (job.name === 'send-followup') {
        const { followUpService } = await import('./followUpService');
        await followUpService.sendFollowUp(job.data.followUpId as string);
      }
    },
    { connection, concurrency: 5 }
  );

  worker.on('failed', (job, err) => {
    console.error(`[queue] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', job => {
    console.log(`[queue] Job ${job.id} completed`);
  });

  return worker;
}
