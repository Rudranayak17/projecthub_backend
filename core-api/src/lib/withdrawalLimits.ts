export const BASE_WITHDRAWAL_LIMIT_INR = 1500;
export const WITHDRAWAL_LIMIT_PER_PROJECT_INR = 500;
export const MAX_WITHDRAWAL_LIMIT_INR = 50000;

export function calculateWithdrawalLimit(completedProjects: number): number {
  const limit = BASE_WITHDRAWAL_LIMIT_INR + completedProjects * WITHDRAWAL_LIMIT_PER_PROJECT_INR;
  return Math.min(limit, MAX_WITHDRAWAL_LIMIT_INR);
}