import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import cron from 'node-cron';
import { connectDB } from './config/db';
import { logger } from './utils/logger';
import { runAgent, getAgentStatus, stopAgent } from './agent/runner';

// Routes
import profileRouter from './routes/profile';
import applicationsRouter from './routes/applications';
import statsRouter from './routes/stats';
import logsRouter from './routes/logs';
import agentRouter from './routes/agent';
import settingsRouter from './routes/settings';

const app = express();
const PORT = parseInt(process.env.PORT || '4000', 10);

// Middleware
app.use(cors({ origin: process.env.NEXTAUTH_URL || 'http://localhost:3000', credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static screenshots
app.use('/screenshots', express.static(path.resolve(process.env.SCREENSHOTS_DIR || './screenshots')));

// Health check
app.get('/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), ...getAgentStatus() });
});

// API Routes
app.use('/api/profile', profileRouter);
app.use('/api/applications', applicationsRouter);
app.use('/api/stats', statsRouter);
app.use('/api/logs', logsRouter);
app.use('/api/agent', agentRouter);
app.use('/api/settings', settingsRouter);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Error handler
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error('Unhandled error:', { error: err.message, stack: err.stack });
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

async function bootstrap() {
  try {
    await connectDB();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`🚀 Backend server running on http://localhost:${PORT}`);
    });

    // Schedule agent
    const cronSchedule = process.env.AGENT_CRON_SCHEDULE || '0 */3 * * *';
    cron.schedule(cronSchedule, async () => {
      logger.info(`⏰ Cron triggered — starting agent run`);
      try {
        await runAgent();
      } catch (err: any) {
        logger.error('Cron agent run failed:', err.message);
      }
    });

    logger.info(`⏰ Agent scheduled: ${cronSchedule}`);
  } catch (err: any) {
    logger.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  logger.info('Shutting down...');
  stopAgent();
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('SIGTERM received. Shutting down...');
  stopAgent();
  process.exit(0);
});

bootstrap();

export default app;
