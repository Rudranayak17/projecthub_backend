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
import dashboardRoutes from './routes/dashboard.js';
import milestoneRoutes from './routes/milestones.js';
import paymentRoutes from './routes/payments.js';
import callRoutes from './routes/calls.js';
import userRoutes from './routes/users.js';
import profileRoutes from './routes/profile.js';
import adminRoutes from './routes/admin.js';
import disputeRoutes from './routes/disputes.js';
import walletRoutes from './routes/wallet.js';
import { backfillMissingUsernames } from './lib/username.js';
import { ensureAdminUser } from './lib/ensureAdmin.js';
import { backfillPlatformFees } from './lib/backfillPlatformFees.js';
import { ensureReferralCodes } from './lib/ensureReferralCodes.js';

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
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/milestones', milestoneRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/users', userRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/disputes', disputeRoutes);
app.use('/api/wallet', walletRoutes);

async function start() {
  await mongoose.connect(config.mongoUri);
  console.log('Connected to MongoDB');

  const backfilled = await backfillMissingUsernames();
  if (backfilled > 0) {
    console.log(`Backfilled usernames for ${backfilled} user(s)`);
  }

  const adminCreated = await ensureAdminUser();
  if (adminCreated) {
    console.log('Default admin account created (admin@gmail.com / Admin@123)');
  }

  const feesBackfilled = await backfillPlatformFees();
  if (feesBackfilled > 0) {
    console.log(`Backfilled platform fees for ${feesBackfilled} record(s)`);
  }

  const referralCodesAdded = await ensureReferralCodes();
  if (referralCodesAdded > 0) {
    console.log(`Generated referral codes for ${referralCodesAdded} user(s)`);
  }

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