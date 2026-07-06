import { Dispute } from '../models/Dispute.js';

export async function generateCaseNumber(): Promise<string> {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `DIS-${date}-`;
  const count = await Dispute.countDocuments({ case_number: { $regex: `^${prefix}` } });
  return `${prefix}${String(count + 1).padStart(4, '0')}`;
}

export function canAccessDispute(
  dispute: { reported_by: { toString(): string }; client_id?: { toString(): string } | null; freelancer_id?: { toString(): string } | null; against_user?: { toString(): string } | null },
  userId: string,
  isAdmin = false,
): boolean {
  if (isAdmin) return true;
  const ids = [
    dispute.reported_by?.toString(),
    dispute.client_id?.toString(),
    dispute.freelancer_id?.toString(),
    dispute.against_user?.toString(),
  ].filter(Boolean);
  return ids.includes(userId);
}