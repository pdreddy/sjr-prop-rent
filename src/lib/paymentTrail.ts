import { rupee, shortMonth } from "./format";

type Part = { month: string; amount: number };

/** "₹2,552 paid → Jul 2026 ₹500 · Sep 2026 ₹469 · … · ₹300 left as credit" */
export function describeApplied(amount: number, appliedTo: Part[], left: number): string {
  const parts = appliedTo.map((a) => `${shortMonth(a.month)} ${rupee(a.amount)}`);
  if (left > 0.004) parts.push(`${rupee(left)} left as credit`);
  return `${rupee(amount)} paid → ${parts.join(" · ") || "kept as credit"}`;
}

/** "Paid from Nov 2026 payment" (or several months), leaving out money paid in the same month. */
export function describePaidFrom(month: string, paidFrom: Part[]): string | null {
  const others = paidFrom.filter((p) => p.month !== month);
  if (!others.length) return null;
  return `Paid ${others.map((p) => `${rupee(p.amount)} from ${shortMonth(p.month)}`).join(", ")} payment`;
}
