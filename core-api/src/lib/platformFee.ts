import { PlatformRevenue } from '../models/PlatformRevenue.js';

export const PLATFORM_FEE_PERCENT = 5;

export function calculatePlatformFee(grossAmount: number) {
  const platform_fee = Math.round(grossAmount * (PLATFORM_FEE_PERCENT / 100));
  const net_amount = grossAmount - platform_fee;
  return {
    gross_amount: grossAmount,
    platform_fee_percent: PLATFORM_FEE_PERCENT,
    platform_fee,
    net_amount,
  };
}

export async function recordPlatformRevenue(data: {
  source_type: 'bid' | 'payment' | 'credit_purchase';
  source_id: string;
  gross_amount: number;
  project_id?: string;
  project_name?: string;
  user_id?: string;
  user_name?: string;
  description: string;
  status?: 'collected' | 'pending';
}) {
  const fees = calculatePlatformFee(data.gross_amount);
  return PlatformRevenue.create({
    source_type: data.source_type,
    source_id: data.source_id,
    project_id: data.project_id,
    project_name: data.project_name,
    user_id: data.user_id,
    user_name: data.user_name,
    description: data.description,
    status: data.status ?? 'collected',
    ...fees,
  });
}