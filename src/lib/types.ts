import type { ElectricityConfig, GeneralSettings } from "./config";
export type { ElectricityConfig, GeneralSettings };

export type PaymentStatus = "PAID" | "UNPAID" | "PARTIAL";
export type AdminRole = "ADMIN" | "SECURITY";

/** Electricity for one plot in one month. N/A: vacant, not moved in yet, or no bill for the month. */
export type ElectricityViewStatus = "PAID" | "PARTIAL" | "UNPAID" | "NA";

/** One plot in one month, read from the tenant's ledger (see lib/monthView.ts). */
export interface UnitMonthView {
  isVacant: boolean;
  /** Occupied and rent has started: the plot counts toward the month's rent totals. */
  applicable: boolean;
  rent: {
    status: PaymentStatus | "NA";
    due: number;
    /** Everything received under this month (before any excess is moved to electricity). */
    received: number;
    /** The part of it counted as rent (what was not used for electricity). */
    paid: number;
    /** Still owed after this month's payment and any rent paid ahead. */
    balance: number;
  };
  electricity: {
    status: ElectricityViewStatus;
    bill: number;
    /** Part of the bill covered by electricity payments (or all of it when marked paid). */
    covered: number;
    balance: number;
    /** Electricity still owed across all of the tenant's months. */
    outstandingTotal: number;
    hasReading: boolean;
  };
}

export interface ElectricityRow {
  unitId: string;
  plotNumber: string;
  tenantName: string | null;
  isBeforeMoveIn: boolean;
  prevReading: number;
  currReading: number;
  electricityAmount: number;
  electricityPaid: boolean;
  /** Part of this month's bill covered by rent overpayments (or all of it if marked paid). */
  electricityCovered: number;
  /** Still owed for this month after overpayments. */
  electricityBalance: number;
  /** Total still owed for electricity across all months for this tenant. */
  outstandingTotal: number;
}

/** The building's own power bill for a month next to what was billed to tenants from their meters. */
export interface BuildingElectricity {
  /** What the electricity company charged for the whole building; null until the admin enters it. */
  actualBill: number | null;
  /** Sum of every tenant's electricity bill for the month. */
  billedToTenants: number;
  /** The months before this one (newest first), with the same two figures. */
  previous?: { month: string; actualBill: number | null; billedToTenants: number }[];
}

export interface ElectricityListResponse {
  month: string;
  /** Admin only: the building's power bill entered for this month. */
  building?: BuildingElectricity;
  ratePerUnit: number;
  config: ElectricityConfig;
  rows: ElectricityRow[];
}

export interface PublicElectricityMonth {
  month: string;
  prevReading: number;
  currReading: number;
  /** Units used; 0 when the meter was not read and the flat default is billed. */
  units: number;
  /** True when there was no meter reading, so the flat default bill applies. */
  isDefault: boolean;
  /** The month is still running and the meter has not been read: nothing billed yet. */
  awaitingReading?: boolean;
  bill: number;
  paid: number;
  balance: number;
  status: ElectricityViewStatus;
  /** Which month's payment covered this bill, and how much. */
  paidFrom: { month: string; amount: number }[];
  /** Electricity money received this month and the bills it went to; `left` is credit still waiting. */
  received: { amount: number; appliedTo: { month: string; amount: number }[]; left: number } | null;
}

export interface PublicRentMonth {
  month: string;
  status: PaymentStatus | "DUE" | "NA";
}

export interface PublicPlot {
  rentMonths: PublicRentMonth[];

  plotNumber: string;
  tenantName: string | null;
  moveInDate: string | null;
  /** DUE: unpaid, but the first-week-of-next-month payment window hasn't passed yet. */
  status: PaymentStatus | "DUE" | "NA";
  electricityStatus: ElectricityViewStatus;
  electricityAmount: number;
  electricityCovered: number;
  electricityBalance: number;
  prevReading: number;
  currReading: number;
  /** Sum of electricity bills across all months that are still unpaid. */
  unpaidElectricityTotal: number;
  unpaidElectricityMonths: { month: string; bill: number; paid: number; amount: number }[];
  /** Every month's electricity for the plot: units, bill, paid and what is still due. */
  electricityMonths: PublicElectricityMonth[];
  electricityTotals: { billed: number; paid: number; due: number };
}

export interface PublicStatusResponse {
  buildingName: string;
  notice: string;
  ratePerUnit: number;
  /** Billing formula in force for the requested month, e.g. "₹7/unit". Electricity tariff only. */
  formula?: string;
  month: string;
  totalPlots: number;
  paidCount: number;
  buildingElectricity?: BuildingElectricity;
  plots: PublicPlot[];
}

export interface UnitDTO {
  id: string;
  plotNumber: string;
  tenantName: string | null;
  moveInDate: string | null;
  phoneNumbers: string[];
  advanceAmount: number;
  advancePaid: number;
  advancePaidDate: string | null;
  advanceNotes: string | null;
  monthlyRent: number;
  maintenanceAmount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentDTO {
  id: string;
  unitId: string;
  month: string;
  paymentStatus: PaymentStatus;
  rentAmount: number;
  maintenanceAmount: number;
  amountPaid: number;
  balanceDue: number;
  paidDate: string | null;
  notes: string | null;
  prevReading: number;
  currReading: number;
  electricityAmount: number;
  electricityPaid: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardRow {
  unit: UnitDTO;
  payment: PaymentDTO | null;
  isVacant: boolean;
  isBeforeMoveIn: boolean;
  effectiveStatus: PaymentStatus;
  /** Rent / maintenance owed for the month when no payment record exists (prorated in the move-in month). */
  expectedRent: number;
  expectedMaintenance: number;
  proratedDays: number | null;
  /** Rent and electricity for the month from the tenant's ledger - the same figures every other tab shows. */
  view: UnitMonthView;
}

export interface DashboardTotals {
  totalExpected: number;
  totalCollected: number;
  numPaid: number;
  numPartial: number;
  numUnpaid: number;
  outstandingBalance: number;
  totalUnits: number;
}

export interface DashboardResponse {
  month: string;
  electricityRatePerUnit: number;
  electricityConfig: ElectricityConfig;
  rows: DashboardRow[];
  totals: DashboardTotals;
}

export type ElectricityMonthStatus = "PAID" | "PARTIAL" | "UNPAID" | "NONE";

export interface ElectricityStatementMonth {
  month: string;
  recorded: boolean;
  rentAmount: number;
  maintenanceAmount: number;
  baseline: number;
  totalPaid: number;
  excess: number;
  credited: number;
  carriedForward: number;
  electricityBill: number;
  balance: number;
  markedPaid: boolean;
  status: ElectricityMonthStatus;
  awaitingReading: boolean;
  rentDue: number;
  rentPaid: number;
  rentBalance: number;
  rentAdvance: number;
  paidFrom: { month: string; amount: number }[];
  appliedTo: { month: string; amount: number }[];
}

export interface ElectricityStatementTenant {
  unitId: string;
  plotNumber: string;
  tenantName: string | null;
  moveInDate: string | null;
  months: ElectricityStatementMonth[];
  totals: { bill: number; credited: number; balance: number; unusedCredit: number };
}

export interface ElectricityStatementResponse {
  ratePerUnit: number;
  config: ElectricityConfig;
  currentMonth: string;
  tenants: ElectricityStatementTenant[];
}

export interface RentalHistoryMonth {
  month: string;
  recorded: boolean;
  status: PaymentStatus | null;
  due: number;
  amountPaid: number;
  balanceDue: number;
  paidDate: string | null;
  /** Days charged when this is the move-in month (rent × days / 30), otherwise null. */
  proratedDays: number | null;
  // The month's record, so it can be edited from the history tab (expected values when nothing is recorded).
  rentAmount: number;
  maintenanceAmount: number;
  notes: string | null;
  prevReading: number;
  currReading: number;
  electricityPaid: boolean;
}

export interface RentalStay {
  tenantName: string;
  moveInDate: string | null;
  movedOutDate: string | null;
  startMonth: string;
  endMonth: string | null;
  monthsPaid: number;
  totalPaid: number;
  months: RentalHistoryMonth[];
}

/** How the current tenant of a plot pays, in plain words and numbers (see lib/plotSummary.ts). */
export interface PlotSummary {
  rating: "good" | "mixed" | "poor" | "new";
  /** Short verdict, e.g. "Pays on time". */
  title: string;
  /** A few plain sentences describing the payment pattern and what is outstanding. */
  text: string;
  months: { billed: number; paidInFull: number; partial: number; overdue: number; dueNow: number };
  /** Payments with a date, against the 7th of their month. usualDay: typical day of the month rent arrives. */
  timing: { onTime: number; late: number; usualDay: number | null; avgDaysLate: number | null };
  rent: { due: number; paid: number; balance: number; advance: number };
  electricity: { billed: number; paid: number; balance: number };
  lastPayment: { date: string; amount: number; month: string } | null;
  /** Months with rent still owed, oldest first. */
  pendingMonths: { month: string; balance: number }[];
  /** Late or missed months and other things worth knowing, newest first. */
  notes: { tone: "good" | "warn" | "bad"; text: string }[];
}

export interface RentalHistoryPlot {
  /** Payment summary for the current tenant; null for a vacant plot. */
  summary: PlotSummary | null;
  /** The current tenant's phone numbers, for sending a thank-you or a reminder. */
  phoneNumbers: string[];
  unitId: string;
  plotNumber: string;
  currentTenant: string | null;
  /** The current tenant's move-in date and the plot's agreed rent, for editing. */
  moveInDate: string | null;
  monthlyRent: number;
  maintenanceAmount: number;
  stays: RentalStay[];
  /** Records filed under months outside every stay (e.g. a payment entered under the wrong month). */
  otherRecords: RentalHistoryMonth[];
}

export interface RentalHistoryResponse {
  currentMonth: string;
  buildingName: string;
  plots: RentalHistoryPlot[];
}

export interface MoveInProrationTenant {
  unitId: string;
  plotNumber: string;
  tenantName: string;
  moveInDate: string | null;
  monthlyRent: number;
  maintenanceAmount: number;
  /** Rent received by the 10th of the month after move-in; null until entered. */
  paidByTenth: number | null;
}

export interface MoveInProrationResponse {
  tenants: MoveInProrationTenant[];
}

export interface RentPaidTenant {
  unitId: string;
  plotNumber: string;
  tenantName: string;
  moveInDate: string | null;
  /** First month a rent record exists: the month after move-in (null without a move-in date). */
  firstRentMonth: string | null;
  monthsBilled: number;
  monthsPaid: number;
  totalDue: number;
  /** Money counted as rent (includes rent paid ahead). */
  totalPaid: number;
  /** Paid above the full monthly rent, counted as electricity. */
  overRent: number;
  balance: number;
  lastPaidDate: string | null;
}

export interface RentPaidResponse {
  currentMonth: string;
  config: ElectricityConfig;
  tenants: RentPaidTenant[];
}

export interface PaymentHistoryMonth {
  month: string;
  /** Payment recorded before the tenant's rent starts - usually belongs to the first rent month. */
  beforeRentStart: boolean;
  /** Filed before the move-in month, so it may belong to an earlier tenant: shown, but left out of the totals. */
  unapplied: boolean;
  recorded: boolean;
  rentDue: number;
  rentPaid: number;
  rentBalance: number;
  /** Rent status from the ledger (rent paid ahead counts); N/A before rent starts. */
  rentStatus: PaymentStatus | "NA";
  /** Rent paid ahead and still unused after this month (covers later shortfalls). */
  rentAdvance: number;
  paidDate: string | null;
  prevReading: number;
  currReading: number;
  electricityBill: number;
  /** Money received for electricity: whatever was paid above rent that month (or the whole bill when marked paid). */
  electricityPaid: number;
  /** Part of this month's bill actually covered, from received money carried forward. */
  electricityCovered: number;
  /** Total received this month before splitting it into rent and electricity. */
  amountReceived: number;
  electricityBalance: number;
  electricityStatus: ElectricityMonthStatus;
  // Full detail shown when a month is opened.
  rentAmount: number;
  maintenanceAmount: number;
  /** Days charged when this is the first (prorated) rent record, otherwise null. */
  proratedDays: number | null;
  paymentStatus: PaymentStatus | null;
  notes: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  electricityUnits: number;
  /** No meter reading for the month, so the flat default (₹750 / ₹500) is billed. */
  electricityDefault: boolean;
  electricityMarkedPaid: boolean;
  /** The month is still running and not yet read: no electricity bill yet. */
  electricityAwaitingReading: boolean;
  /** The months whose extra payment covered this bill. */
  electricityPaidFrom: { month: string; amount: number }[];
  /** The bills this month's extra payment went to, oldest first. */
  electricityAppliedTo: { month: string; amount: number }[];
  /** Paid above rent + maintenance this month (goes to electricity). */
  overpayment: number;
  /** Unused overpayment credit carried into the next month. */
  creditCarriedForward: number;
}

export interface PaymentHistoryTenant {
  unitId: string;
  plotNumber: string;
  tenantName: string;
  moveInDate: string | null;
  firstRentMonth: string | null;
  months: PaymentHistoryMonth[];
  totals: {
    /** Everything received, before it is split into rent and electricity. */
    totalReceived: number;
    rentDue: number;
    rentPaid: number;
    rentBalance: number;
    /** Rent paid ahead that is still unused. */
    rentAdvance: number;
    electricityBill: number;
    electricityPaid: number;
    electricityBalance: number;
    /** Overpayment not yet used by an electricity bill. */
    unusedCredit: number;
  };
}

export interface PaymentHistoryResponse {
  currentMonth: string;
  ratePerUnit: number;
  config: ElectricityConfig;
  tenants: PaymentHistoryTenant[];
}

// ---- Admin summary tab ----
export interface SummaryTrendMonth {
  month: string;
  rentExpected: number;
  rentCollected: number;
  electricityBilled: number;
  electricityCovered: number;
  electricityDue: number;
}

export interface SummaryDueRow {
  plotNumber: string;
  tenantName: string | null;
  rentDue: number;
  electricityDue: number;
  total: number;
}

export interface SummaryResponse {
  month: string;
  plots: { total: number; occupied: number; vacant: number; notStarted: number; applicable: number };
  rent: {
    expected: number;
    collected: number;
    outstanding: number;
    collectedPct: number;
    counts: { paid: number; partial: number; unpaid: number };
  };
  electricity: {
    billed: number;
    covered: number;
    due: number;
    /** Plots with a current meter reading this month, out of the plots that apply. */
    readingsEntered: number;
    readingsExpected: number;
    counts: { paid: number; partial: number; unpaid: number; none: number };
    formula: string;
  };
  /** Up to 6 months ending at `month`, oldest first. */
  trend: SummaryTrendMonth[];
  /** Plots owing the most this month (rent + electricity), largest first. */
  topDue: SummaryDueRow[];
}

// ---- Admin activity log (what was entered or changed) ----
export interface ActivityChange {
  label: string;
  key: string;
  from: unknown;
  to: unknown;
}
export interface ActivityEntry {
  id: string;
  createdAt: string;
  adminUsername: string;
  action: string;
  recordType: string;
  group: "Payment" | "Electricity" | "Unit" | "Settings" | "Other";
  recordId: string | null;
  plotNumber: string | null;
  tenantName: string | null;
  month: string | null;
  changes: ActivityChange[];
}
export interface ActivityLogResponse {
  entries: ActivityEntry[];
  hasMore: boolean;
}
