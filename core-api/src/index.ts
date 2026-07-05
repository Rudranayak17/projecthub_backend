import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { createServer } from 'http';
import { config } from './config.js';
import { attachWebSocket } from './ws.js';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import bidRoutes from './routes/bids.js';
import creditRoutes from './routes/credits.js';
import conversationRoutes from './routes/conversations.js';

const app = express();

app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json({ limit: '10mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'core-api' });
});

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/bids', bidRoutes);
app.use('/api/credits', creditRoutes);
app.use('/api/conversations', conversationRoutes);

async function start() {
  await mongoose.connect(config.mongoUri);
  console.log('Connected to MongoDB');

  const server = createServer(app);
  await attachWebSocket(server);

  server.listen(config.port, () => {
    console.log(`Core API running on http://localhost:${config.port}`);
    console.log(`WebSocket available at ws://localhost:${config.port}/ws`);
  });
}

start().catch((err) => {
  console.error('Failed to start core-api:', err);
  process.exit(1);
});