import { firstRentMonth, isBeforeBuildingOpened, monthOfDate } from "./month";
import { BUILDING_READY_MONTH } from "./constants";
import { buildElectricityStatement, statementStartMonth, type StatementMonth, type StatementPayment } from "./electricityLedger";
import { expectedForMonth } from "./proration";
import { computeElectricityUnits, hasMeterReading } from "./electricity";
import type { ElectricityConfig, PaymentHistoryMonth, PaymentHistoryTenant, PaymentStatus } from "./types";

/** The parts of a plot and of a month's record the ledger reads (the stored records satisfy both). */
export interface LedgerUnit {
  id: string;
  plotNumber: string;
  tenantName: string | null;
  moveInDate: Date | null;
  monthlyRent: number;
  maintenanceAmount: number;
}
export interface LedgerRecord extends StatementPayment {
  unitId: string;
  paymentStatus: PaymentStatus;
  paidDate?: Date | null;
  notes?: string | null;
  updatedBy?: string | null;
  updatedAt?: Date | null;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** The moment the ledger is read at: now when `currentMonth` is this month, otherwise late in that month. */
function asOf(currentMonth: string, now: Date): Date {
  return monthOfDate(now) === currentMonth ? now : new Date(`${currentMonth}-28T12:00:00Z`);
}

/**
 * A tenant's month-by-month statement with rent and electricity split the same way on every tab: from the
 * joining month (or the earliest record) through `currentMonth`.
 */
export function buildTenantStatement(unit: LedgerUnit, payments: LedgerRecord[], rate: ElectricityConfig, currentMonth: string, now: Date = new Date()): StatementMonth[] {
  // A date before the building opened is a wrong year: bill nothing from it rather than from May.
  const first = isBeforeBuildingOpened(unit.moveInDate) ? null : firstRentMonth(unit.moveInDate);
  const unitPayments = payments.filter((p) => p.unitId === unit.id);
  const joinMonth = unit.moveInDate?.toISOString().slice(0, 7);
  const start = statementStartMonth(unit.moveInDate, unitPayments.map((p) => p.month), BUILDING_READY_MONTH);
  const noRent = (month: string) => first === null || month < first;
  return start <= currentMonth
    ? buildElectricityStatement(unitPayments, rate, start, currentMonth, unit.plotNumber, asOf(currentMonth, now), {
        // Rent is owed from the first rent month: the month's record, or what was expected when nothing is recorded.
        due: (month, recorded, baseline) => {
          if (noRent(month)) return 0;
          if (recorded) return baseline;
          const e = expectedForMonth(unit, month);
          return e.rent + e.maintenance;
        },
        // Money filed under the move-in month itself is rent paid ahead for the first rent month.
        aheadMonths: new Set(first !== null && joinMonth && joinMonth < first ? [joinMonth] : []),
      })
    : [];

}

// The one ledger for a tenant: rent (with rent paid ahead) and electricity (with its credit) month by
// month. Every tab - admin and public, month views and histories - reads its numbers from here.
export function buildPaymentHistory(
  unit: LedgerUnit,
  payments: LedgerRecord[],
  rate: ElectricityConfig,
  currentMonth: string,
  now: Date = new Date(),
): PaymentHistoryTenant {
  // A date before the building opened is a wrong year: bill nothing from it rather than from May.
  const first = isBeforeBuildingOpened(unit.moveInDate) ? null : firstRentMonth(unit.moveInDate);
  const unitPayments = payments.filter((p) => p.unitId === unit.id);
  // Same months and the same rent/electricity split as the Electricity bills tab, so both tabs agree.
  // Rent only starts the month after move-in - earlier months are flagged and never billed.
  const joinMonth = unit.moveInDate?.toISOString().slice(0, 7);
  const noRent = (month: string) => first === null || month < first;
  const statement = buildTenantStatement(unit, payments, rate, currentMonth, now);

  const months: PaymentHistoryMonth[] = statement
    .map((m) => {
      const record = unitPayments.find((p) => p.month === m.month);
      const before = first !== null && m.month < first;
      if (before && !record) return null; // nothing to show for a month before rent starts
      if (first === null && !record) return null; // no move-in date: nothing is known to be owed
      const expected = expectedForMonth(unit, m.month);
      const received = record?.amountPaid ?? 0;
      // Status follows the ledger, so a month covered by rent paid ahead (or cleared by a later payment) is
      // paid. Without a usable move-in date nothing is billed, so a record keeps the status saved on it.
      const rentStatus: PaymentHistoryMonth["rentStatus"] = before
        ? "NA"
        : first === null
          ? record?.paymentStatus ?? "NA"
          : m.rentBalance <= 0 ? "PAID" : m.rentBalance < m.rentDue ? "PARTIAL" : "UNPAID";
      return {
        month: m.month, beforeRentStart: before, unapplied: before && m.month !== joinMonth, recorded: !!record,
        rentDue: m.rentDue, rentPaid: m.rentPaid, rentBalance: cents(m.rentBalance), rentStatus, rentAdvance: cents(m.rentAdvance),
        paidDate: record?.paidDate?.toISOString() ?? null, prevReading: record?.prevReading ?? 0, currReading: record?.currReading ?? 0,
        electricityBill: cents(m.electricityBill), electricityPaid: cents(m.excess + (m.markedPaid ? m.electricityBill : 0)), electricityCovered: cents(m.credited),
        electricityBalance: cents(m.balance), electricityStatus: m.status, amountReceived: received,
        rentAmount: record?.rentAmount ?? expected.rent, maintenanceAmount: record?.maintenanceAmount ?? expected.maintenance,
        proratedDays: !noRent(m.month) && expected.proration.prorated ? expected.proration.days : null, paymentStatus: record?.paymentStatus ?? null,
        notes: record?.notes ?? null, updatedBy: record?.updatedBy ?? null, updatedAt: record?.updatedAt?.toISOString() ?? null,
        electricityUnits: computeElectricityUnits(record?.prevReading ?? 0, record?.currReading ?? 0), electricityDefault: !!record && !hasMeterReading(record.currReading) && !m.awaitingReading, electricityMarkedPaid: m.markedPaid,
        electricityAwaitingReading: m.awaitingReading,
        electricityPaidFrom: m.paidFrom, electricityAppliedTo: m.appliedTo,
        overpayment: m.excess, creditCarriedForward: cents(m.carriedForward),
      };
    })
    .filter((m): m is PaymentHistoryMonth => m !== null);
  const sum = (pick: (m: PaymentHistoryMonth) => number) => cents(months.filter((m) => !m.unapplied).reduce((s, m) => s + pick(m), 0));
  return {
    unitId: unit.id,
    plotNumber: unit.plotNumber,
    tenantName: unit.tenantName!.trim(),
    moveInDate: unit.moveInDate?.toISOString() ?? null,
    firstRentMonth: first,
    months,
    totals: {
      totalReceived: sum((m) => m.amountReceived), rentDue: sum((m) => m.rentDue), rentPaid: sum((m) => m.rentPaid), rentBalance: sum((m) => m.rentBalance), rentAdvance: months.length ? months[months.length - 1].rentAdvance : 0,
      electricityBill: sum((m) => m.electricityBill), electricityPaid: sum((m) => m.electricityPaid), electricityBalance: sum((m) => m.electricityBalance),
      unusedCredit: statement.length ? cents(statement[statement.length - 1].carriedForward) : 0,
    },
  };
}
