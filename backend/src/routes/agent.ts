import { Router, Request, Response } from 'express';
import { runAgent, getAgentStatus, stopAgent, getTodayApplicationCount } from '../agent/runner';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/agent/status
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = getAgentStatus();
    const appliedToday = await getTodayApplicationCount();
    const dailyLimit = parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10);
    res.json({
      ...status,
      appliedToday,
      dailyLimit,
      remainingSlots: Math.max(0, dailyLimit - appliedToday),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/agent/start
router.post('/start', async (_req: Request, res: Response) => {
  try {
    const status = getAgentStatus();
    if (status.running) {
      return res.status(409).json({ error: 'Agent is already running', runId: status.runId });
    }
    // Start asynchronously - don't await
    setImmediate(() => {
      runAgent().catch((err) => logger.error('Manual agent run failed:', err.message));
    });
    res.json({ message: 'Agent run triggered', status: 'starting' });
  } catch (err: any) {
    logger.error('POST /api/agent/start error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/agent/stop
router.post('/stop', (_req: Request, res: Response) => {
  try {
    stopAgent();
    res.json({ message: 'Stop signal sent to agent' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
