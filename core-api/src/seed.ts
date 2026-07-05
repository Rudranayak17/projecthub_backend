import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from './config.js';
import { User } from './models/User.js';
import { Project } from './models/Project.js';
import { Bid } from './models/Bid.js';
import { Conversation } from './models/Conversation.js';
import { Message } from './models/Message.js';
import { CreditBalance, CreditTransaction, CreditPlan } from './models/Credit.js';

const creditPlans = [
  { id: 'starter', name: 'Starter Pack', credits: 10, price_inr: 399, type: 'one_time', popular: false, description: 'Perfect for trying out the platform' },
  { id: 'pro', name: 'Pro Pack', credits: 30, price_inr: 999, type: 'one_time', popular: true, description: 'Most popular for active bidders' },
  { id: 'power', name: 'Power Pack', credits: 75, price_inr: 1999, type: 'one_time', popular: false, description: 'Best value for serious freelancers' },
  { id: 'basic_sub', name: 'Basic Monthly', credits: 15, price_inr: 599, type: 'subscription', popular: false, description: '15 credits every month' },
  { id: 'pro_sub', name: 'Pro Monthly', credits: 40, price_inr: 1399, type: 'subscription', popular: true, description: '40 credits/month + priority support' },
  { id: 'agency_sub', name: 'Agency Monthly', credits: 120, price_inr: 3499, type: 'subscription', popular: false, description: 'For teams and agencies' },
];

const projects = [
  {
    title: 'E-Commerce Platform with Custom CMS',
    description: 'Build a scalable e-commerce platform with a custom CMS, payment integration, and inventory management.',
    budget: 950000,
    deadline: '2026-08-15',
    category: 'Web Development',
    skills: ['React', 'Node.js', 'PostgreSQL', 'Stripe', 'TypeScript'],
    image: 'https://images.pexels.com/photos/270408/pexels-photo-270408.jpeg?auto=compress&cs=tinysrgb&w=800&h=500&fit=crop',
    bids_count: 3,
  },
  {
    title: 'iOS Fitness Tracking App',
    description: 'Design and develop a cross-platform fitness tracking app with workout logging and Apple Health integration.',
    budget: 680000,
    deadline: '2026-09-01',
    category: 'Mobile Apps',
    skills: ['Swift', 'React Native', 'HealthKit', 'Firebase'],
    image: 'https://images.pexels.com/photos/4761779/pexels-photo-4761779.jpeg?auto=compress&cs=tinysrgb&w=800&h=500&fit=crop',
    bids_count: 1,
  },
  {
    title: 'React Dashboard for Analytics Platform',
    description: 'Build a real-time analytics dashboard with charts, filters, and WebSocket data streaming.',
    budget: 580000,
    deadline: '2026-08-20',
    category: 'Web Development',
    skills: ['React', 'D3.js', 'WebSocket', 'TypeScript'],
    image: 'https://images.pexels.com/photos/590022/pexels-photo-590022.jpeg?auto=compress&cs=tinysrgb&w=800&h=500&fit=crop',
    bids_count: 1,
  },
];

async function seed() {
  await mongoose.connect(config.mongoUri);
  console.log('Seeding database...');

  await Promise.all([
    User.deleteMany({}),
    Project.deleteMany({}),
    Bid.deleteMany({}),
    Conversation.deleteMany({}),
    Message.deleteMany({}),
    CreditBalance.deleteMany({}),
    CreditTransaction.deleteMany({}),
    CreditPlan.deleteMany({}),
  ]);

  await CreditPlan.insertMany(creditPlans);

  const password = await bcrypt.hash('demo', 10);

  const client = await User.create({
    email: 'client@demo.com',
    password,
    full_name: 'Sarah Chen',
    role: 'client',
    avatar: 'https://ui-avatars.com/api/?name=SC&background=1385f5&color=fff&bold=true',
  });

  const freelancer = await User.create({
    email: 'freelancer@demo.com',
    password,
    full_name: 'Alex Turner',
    role: 'freelancer',
    avatar: 'https://ui-avatars.com/api/?name=AT&background=1ac07f&color=fff&bold=true',
    skills: ['React', 'Node.js', 'TypeScript'],
    rating: 4.9,
    completed_projects: 42,
  });

  const priya = await User.create({
    email: 'priya@demo.com',
    password,
    full_name: 'Priya Singh',
    role: 'freelancer',
    avatar: 'https://ui-avatars.com/api/?name=PS&background=f59e0b&color=fff&bold=true',
  });

  for (const user of [client, freelancer, priya]) {
    await CreditBalance.create({ user_id: user._id, balance: 47, lifetime_earned: 50 });
    await CreditTransaction.create({
      user_id: user._id,
      amount: 20,
      type: 'bonus',
      description: 'Welcome bonus credits',
    });
  }

  const createdProjects = [];
  for (const [i, p] of projects.entries()) {
    const author = i === 0 ? client : i === 1 ? client : client;
    const project = await Project.create({
      ...p,
      author_name: author.full_name,
      author_avatar: author.avatar,
      user_id: author._id,
      status: 'open',
    });
    createdProjects.push(project);
  }

  await Bid.create([
    {
      project_id: createdProjects[0].id,
      user_id: freelancer._id,
      bidder_name: freelancer.full_name,
      bidder_avatar: freelancer.avatar,
      amount: 850000,
      delivery_days: 45,
      cover_letter: 'I have 6 years of experience building scalable e-commerce platforms.',
      credits_spent: 1,
    },
    {
      project_id: createdProjects[0].id,
      user_id: priya._id,
      bidder_name: priya.full_name,
      bidder_avatar: priya.avatar,
      amount: 920000,
      delivery_days: 40,
      cover_letter: 'Full-stack developer specializing in e-commerce with 20+ live stores.',
      credits_spent: 1,
    },
    {
      project_id: createdProjects[2].id,
      user_id: freelancer._id,
      bidder_name: freelancer.full_name,
      bidder_avatar: freelancer.avatar,
      amount: 520000,
      delivery_days: 30,
      cover_letter: 'Experienced React developer with D3.js and WebSocket expertise.',
      credits_spent: 1,
    },
  ]);

  const conversation = await Conversation.create({
    project_id: createdProjects[0].id,
    project_name: createdProjects[0].title,
    participants: [client._id, freelancer._id],
    other_user: freelancer.full_name,
    other_user_avatar: freelancer.avatar,
    last_message: 'Sounds good! Let me work on that.',
    last_message_time: new Date(),
    unread_counts: new Map([[client._id.toString(), 0], [freelancer._id.toString(), 0]]),
  });

  await Message.insertMany([
    {
      conversation_id: conversation.id,
      sender_id: client._id.toString(),
      text: 'Hi Alex! I reviewed your bid and would love to discuss the project scope.',
      type: 'text',
      status: 'sent',
      created_at: new Date(Date.now() - 3600000 * 5),
    },
    {
      conversation_id: conversation.id,
      sender_id: freelancer._id.toString(),
      text: 'Thanks Sarah! I can start next week. Do you have the design files ready?',
      type: 'text',
      status: 'sent',
      created_at: new Date(Date.now() - 3600000 * 4),
    },
    {
      conversation_id: conversation.id,
      sender_id: client._id.toString(),
      text: 'Yes, I will share the Figma link shortly.',
      type: 'text',
      status: 'sent',
      created_at: new Date(Date.now() - 3600000 * 2),
    },
    {
      conversation_id: conversation.id,
      sender_id: freelancer._id.toString(),
      text: 'Sounds good! Let me work on that.',
      type: 'text',
      status: 'sent',
      created_at: new Date(Date.now() - 3600000),
    },
  ]);

  console.log('Seed complete!');
  console.log('Demo accounts:');
  console.log('  client@demo.com / demo');
  console.log('  freelancer@demo.com / demo');

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});