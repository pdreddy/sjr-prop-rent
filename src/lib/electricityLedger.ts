import { computeElectricityAmount, isAwaitingReading, resolveConfig, type ElectricityConfigInput } from "./electricity";

const cents = (n: number) => Math.round(n * 100) / 100;

export interface LedgerPayment {
  month: string;
  rentAmount: number;
  maintenanceAmount: number;
  amountPaid: number;
  prevReading?: number | null;
  currReading?: number | null;
  electricityPaid?: boolean | null;
}

export interface LedgerEntry {
  month: string;
  bill: number;
  /** Part of the bill covered by overpaid rent (or the whole bill if marked paid manually). */
  paid: number;
  balance: number;
}

// Money a tenant pays over rent + maintenance goes to electricity first: it clears the tenant's
// unpaid electricity bills, oldest month first. A small excess (under the configured limit, e.g. ₹500 or
// ₹1,000) is electricity in full and any part not needed yet waits as credit for the next bill. A larger
// excess only counts as electricity up to what is owed at that point; the rest is rent paid ahead.
// A bill marked paid by hand is settled as-is and does not draw on the credit.
export function buildElectricityLedger(payments: LedgerPayment[], rate: ElectricityConfigInput, plotNumber?: string): LedgerEntry[] {
  const sorted = [...payments].sort((a, b) => a.month.localeCompare(b.month));
  if (!sorted.length) return [];
  return buildElectricityStatement(sorted, rate, sorted[0].month, sorted[sorted.length - 1].month, plotNumber)
    .filter((m) => m.recorded)
    .map((m) => ({ month: m.month, bill: m.electricityBill, paid: m.credited, balance: m.balance }));
}

// ---- Month-by-month statement per tenant (admin "Electricity bills" tab) ----

export type ElectricityMonthStatus = "PAID" | "PARTIAL" | "UNPAID" | "NONE";

export interface StatementMonth {
  month: string;
  /** False when no payment record exists for the month at all. */
  recorded: boolean;
  rentAmount: number;
  maintenanceAmount: number;
  /** Rent + maintenance: the baseline a payment has to cover before it counts as electricity. */
  baseline: number;
  totalPaid: number;
  /** Part paid over the baseline this month that counts as an electricity payment (small excess only). */
  excess: number;
  /** Overpayment credit (this month's plus carried forward) applied to this month's bill. */
  credited: number;
  /** Unused credit carried into the following months. */
  carriedForward: number;
  electricityBill: number;
  balance: number;
  markedPaid: boolean;
  status: ElectricityMonthStatus;
  /** The month is still running and its meter has not been read, so nothing is billed yet. */
  awaitingReading: boolean;
  /** Where the money that covered this bill came from: the month whose extra payment paid it. */
  paidFrom: { month: string; amount: number }[];
  /** Where this month's extra payment went: the bills it paid, oldest first. */
  appliedTo: { month: string; amount: number }[];
}

export interface StatementPayment extends LedgerPayment {
  month: string;
}

export function monthsBetween(start: string, end: string): string[] {
  const months: string[] = [];
  let [y, m] = start.split("-").map(Number);
  const [endY, endM] = end.split("-").map(Number);
  while (y < endY || (y === endY && m <= endM)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

/**
 * First month of a tenant's statement: the joining month, or the earliest record when no joining date
 * is known, never earlier than the month the building opened. Every tab starts from this same month.
 */
export function statementStartMonth(moveInDate: Date | string | null | undefined, recordedMonths: string[], buildingReadyMonth: string): string {
  const iso = moveInDate instanceof Date ? moveInDate.toISOString() : moveInDate;
  const start = iso?.slice(0, 7) ?? [...recordedMonths].sort()[0] ?? buildingReadyMonth;
  return start < buildingReadyMonth ? buildingReadyMonth : start;
}

// Every month from the tenant's joining month through `currentMonth`, including months with no payment
// record (shown as NONE), each with the numbers that produced its status. Electricity payments settle the
// oldest unpaid bill first, so a payment made later can clear an earlier month.
export function buildElectricityStatement(
  payments: StatementPayment[],
  rate: ElectricityConfigInput,
  startMonth: string,
  currentMonth: string,
  plotNumber?: string,
  now: Date = new Date()
): StatementMonth[] {
  const byMonth = new Map(payments.map((p) => [p.month, p]));
  const limit = resolveConfig(rate).excessLimit;
  const months: StatementMonth[] = monthsBetween(startMonth, currentMonth).map((month) => {
    const p = byMonth.get(month);
    if (!p) {
      return {
        month, recorded: false, rentAmount: 0, maintenanceAmount: 0, baseline: 0, totalPaid: 0, excess: 0,
        credited: 0, carriedForward: 0, electricityBill: 0, balance: 0, markedPaid: false, status: "NONE",
        awaitingReading: false, paidFrom: [], appliedTo: [],
      };
    }
    const baseline = p.rentAmount + p.maintenanceAmount;
    const markedPaid = !!p.electricityPaid;
    // The month in progress is not billed until its meter is read (no default bill yet).
    const awaitingReading = !markedPaid && isAwaitingReading(p.month, p.currReading, now);
    const bill = awaitingReading ? 0 : computeElectricityAmount(p.prevReading ?? 0, p.currReading ?? 0, rate, plotNumber, p.month);
    return {
      month, recorded: true, rentAmount: p.rentAmount, maintenanceAmount: p.maintenanceAmount, baseline,
      totalPaid: p.amountPaid, excess: 0, credited: markedPaid ? bill : 0, carriedForward: 0, electricityBill: bill,
      balance: markedPaid ? 0 : bill, markedPaid, status: "NONE", awaitingReading, paidFrom: [], appliedTo: [],
    };
  });

  let credit = 0;
  // Unused credit by the month it was paid in, oldest first, so each bill can say where its money came from.
  const pool: { from: StatementMonth; amount: number }[] = [];
  // Pays open bills (up to and including month index `upTo`) oldest first from the credit.
  const settle = (upTo: number) => {
    for (let j = 0; j <= upTo && credit > 0.004; j++) {
      const m = months[j];
      while (m.balance > 0 && pool.length) {
        const source = pool[0];
        const pay = cents(Math.min(source.amount, m.balance));
        m.credited = cents(m.credited + pay);
        m.balance = cents(m.balance - pay);
        credit = cents(credit - pay);
        source.amount = cents(source.amount - pay);
        m.paidFrom.push({ month: source.from.month, amount: pay });
        source.from.appliedTo.push({ month: m.month, amount: pay });
        if (source.amount <= 0.004) pool.shift();
      }
    }
  };
  months.forEach((m, i) => {
    const over = m.recorded ? m.totalPaid - m.baseline : 0;
    if (over > 0) {
      // What is still owed for electricity up to this month, after any credit already waiting.
      const owed = months.slice(0, i + 1).reduce((sum, x) => sum + x.balance, 0) - credit;
      m.excess = cents(over < limit ? over : Math.min(over, Math.max(0, owed)));
      credit = cents(credit + m.excess);
      if (m.excess > 0) pool.push({ from: m, amount: m.excess });
    }
    settle(i);
    m.carriedForward = credit;
  });
  for (const m of months) {
    if (!m.recorded) continue;
    if (m.electricityBill <= 0 && !m.markedPaid) m.status = "NONE"; // no meter reading to bill yet
    else if (m.markedPaid || m.balance <= 0) m.status = "PAID";
    else if (m.credited > 0) m.status = "PARTIAL";
    else m.status = "UNPAID";
  }
  return months;
}
