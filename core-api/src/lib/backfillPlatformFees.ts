import { Bid } from '../models/Bid.js';
import { Payment } from '../models/Payment.js';
import { PlatformRevenue } from '../models/PlatformRevenue.js';
import { calculatePlatformFee, recordPlatformRevenue } from './platformFee.js';

export async function backfillPlatformFees() {
  let updated = 0;

  const bids = await Bid.find({ $or: [{ platform_fee: { $exists: false } }, { platform_fee: 0 }] });
  for (const bid of bids) {
    const fees = calculatePlatformFee(bid.amount);
    bid.platform_fee_percent = fees.platform_fee_percent;
    bid.platform_fee = fees.platform_fee;
    bid.net_amount = fees.net_amount;
    await bid.save();

    const exists = await PlatformRevenue.findOne({ source_type: 'bid', source_id: bid.id });
    if (!exists) {
      await recordPlatformRevenue({
        source_type: 'bid',
        source_id: bid.id,
        gross_amount: bid.amount,
        project_id: bid.project_id,
        user_id: bid.user_id.toString(),
        user_name: bid.bidder_name,
        description: `5% platform fee on bid`,
        status: 'collected',
      });
    }
    updated += 1;
  }

  const payments = await Payment.find({
    $or: [{ platform_fee: { $exists: false } }, { platform_fee: 0 }],
  });
  for (const payment of payments) {
    const fees = calculatePlatformFee(payment.amount);
    payment.platform_fee_percent = fees.platform_fee_percent;
    payment.platform_fee = fees.platform_fee;
    payment.freelancer_payout = fees.net_amount;
    await payment.save();

    const exists = await PlatformRevenue.findOne({ source_type: 'payment', source_id: payment.id });
    if (!exists) {
      await recordPlatformRevenue({
        source_type: 'payment',
        source_id: payment.id,
        gross_amount: payment.amount,
        project_id: payment.project_id,
        project_name: payment.project_name,
        user_id: payment.client_id.toString(),
        user_name: payment.client_name,
        description: `5% platform fee on payment for "${payment.milestone_title || payment.project_name}"`,
        status: payment.status === 'paid' ? 'collected' : 'pending',
      });
    }
    updated += 1;
  }

  return updated;
}