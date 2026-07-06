import { User } from '../models/User.js';

export function slugifyUsername(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return slug || 'user';
}

export function normalizeUsernameQuery(q: string): string {
  return q.trim().replace(/^@+/, '').toLowerCase();
}

export async function generateUsername(fullName: string, excludeId?: string): Promise<string> {
  const base = slugifyUsername(fullName);
  let candidate = base;
  let suffix = 0;

  while (true) {
    const filter: Record<string, unknown> = { username: candidate };
    if (excludeId) filter._id = { $ne: excludeId };
    const exists = await User.exists(filter);
    if (!exists) return candidate;
    suffix += 1;
    candidate = `${base}${suffix}`.slice(0, 30);
  }
}

export async function backfillMissingUsernames(): Promise<number> {
  const users = await User.find({ $or: [{ username: { $exists: false } }, { username: '' }] });
  let count = 0;
  for (const user of users) {
    user.username = await generateUsername(user.full_name, user._id.toString());
    await user.save();
    count += 1;
  }
  return count;
}