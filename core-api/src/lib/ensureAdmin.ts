import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

const ADMIN_EMAIL = 'admin@gmail.com';
const ADMIN_PASSWORD = 'Admin@123';

export async function ensureAdminUser() {
  const existing = await User.findOne({ email: ADMIN_EMAIL });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return false;
  }

  const hashed = await bcrypt.hash(ADMIN_PASSWORD, 10);
  await User.create({
    email: ADMIN_EMAIL,
    password: hashed,
    full_name: 'Platform Admin',
    username: 'platform_admin',
    role: 'admin',
    avatar: 'https://ui-avatars.com/api/?name=PA&background=7c3aed&color=fff&bold=true',
  });

  return true;
}