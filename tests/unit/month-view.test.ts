import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ELECTRICITY_CONFIG } from "../../src/lib/config";
import { buildLedgers, buildUnitMonthView } from "../../src/lib/monthView";
import { buildSummary } from "../../src/lib/summary";
import { publicRentMonths } from "../../src/lib/publicRentHistory";
import type { LedgerRecord } from "../../src/lib/paymentHistory";

// Moved in on the 16th: the first rent record (August) is 15 of 30 days = 5,000 + 500.
const unit = { id: "u", plotNumber: "102", tenantName: "Asha", active: true, monthlyRent: 10000, maintenanceAmount: 1000, moveInDate: new Date("2026-07-16T00:00:00Z") };
const record = (month: string, rent: number, maint: number, paid: number, status: LedgerRecord["paymentStatus"], prev: number, curr: number): LedgerRecord => ({
  unitId: "u", month, rentAmount: rent, maintenanceAmount: maint, amountPaid: paid, paymentStatus: status, prevReading: prev, currReading: curr, electricityPaid: false,
});
const payments = [
  // A full month paid on a part month: 5,500 is rent paid ahead (that month's own electricity was paid by hand).
  { ...record("2026-08", 5000, 500, 11000, "PAID", 0, 0), electricityPaid: true },
  record("2026-09", 10000, 1000, 5500, "PARTIAL", 0, 100), // the record alone says partial; with the advance it is paid
  record("2026-10", 10000, 1000, 11500, "PAID", 100, 150), // 500 over rent goes to the oldest open bill (September)
];
const config = DEFAULT_ELECTRICITY_CONFIG;
const ledger = buildLedgers([unit], payments, config, "2026-11").get("u")!;
const view = (month: string) => buildUnitMonthView(unit, ledger, payments.find((p) => p.month === month), month);

test("a month covered by rent paid ahead is paid, with no balance", () => {
  const september = view("2026-09");
  assert.equal(september.rent.status, "PAID");
  assert.equal(september.rent.balance, 0);
  assert.equal(september.rent.due, 11000);
});

test("a small excess over rent pays the oldest open electricity bill first", () => {
  const september = view("2026-09");
  assert.deepEqual([september.electricity.status, september.electricity.bill, september.electricity.covered, september.electricity.balance], ["PARTIAL", 700, 500, 200]);
  const october = view("2026-10");
  assert.deepEqual([october.electricity.status, october.electricity.bill, october.electricity.balance], ["UNPAID", 350, 350]);
  const sep = ledger.months.find((m) => m.month === "2026-09")!;
  const oct = ledger.months.find((m) => m.month === "2026-10")!;
  assert.deepEqual(sep.electricityPaidFrom, [{ month: "2026-10", amount: 500 }]);
  assert.deepEqual(oct.electricityAppliedTo, [{ month: "2026-09", amount: 500 }]);
});

test("a month without a record owes rent but has no electricity bill yet", () => {
  const november = view("2026-11");
  assert.deepEqual([november.rent.status, november.rent.due, november.rent.balance], ["UNPAID", 11000, 11000]);
  assert.deepEqual([november.electricity.status, november.electricity.bill], ["NA", 0]);
  assert.equal(november.electricity.outstandingTotal, ledger.totals.electricityBalance);
});

test("nothing applies before the tenant moves in, or on a vacant plot", () => {
  assert.equal(view("2026-06").applicable, false);
  assert.equal(view("2026-07").rent.status, "NA"); // move-in month: rent starts the month after
  const vacant = buildUnitMonthView({ ...unit, tenantName: null }, undefined, undefined, "2026-10");
  assert.deepEqual([vacant.isVacant, vacant.rent.status, vacant.electricity.status], [true, "NA", "NA"]);
});

test("the month view, the summary and the public history all read the same ledger", () => {
  const summary = buildSummary([unit], payments, config, "2026-09");
  assert.deepEqual(summary.rent.counts, { paid: 1, partial: 0, unpaid: 0 });
  assert.equal(summary.rent.outstanding, view("2026-09").rent.balance);
  assert.equal(summary.electricity.due, view("2026-09").electricity.balance);
  assert.equal(summary.trend.at(-1)?.electricityDue, summary.electricity.due);
  const publicStatus = publicRentMonths(ledger).find((m) => m.month === "2026-09")?.status;
  assert.equal(publicStatus, view("2026-09").rent.status);
});

test("a large extra payment clears the unpaid electricity bills, oldest first, and says where it went", () => {
  // Plot 503 from the live site: four months unpaid, then ₹2,552 paid over November's rent.
  const plot = { id: "p", plotNumber: "503", tenantName: "Rahul", active: true, monthlyRent: 20000, maintenanceAmount: 0, moveInDate: new Date("2026-06-15T00:00:00Z") };
  const pay = (month: string, paid: number, prev: number, curr: number): LedgerRecord => ({
    unitId: "p", month, rentAmount: 20000, maintenanceAmount: 0, amountPaid: paid, paymentStatus: "PAID", prevReading: prev, currReading: curr, electricityPaid: false,
  });
  const records = [pay("2026-07", 20000, 0, 0), pay("2026-08", 20500, 0, 0), pay("2026-09", 20000, 0, 55), pay("2026-10", 20000, 55, 148.9), pay("2026-11", 22552, 148.9, 240.7), pay("2026-12", 20000, 0, 0)];
  const l = buildLedgers([plot], records, { ...config, defaultStandard: 500, highPlots: [] }, "2026-12").get("p")!;
  const m = (month: string) => l.months.find((x) => x.month === month)!;
  const bills = ["2026-07", "2026-09", "2026-10", "2026-11"].map((x) => m(x).electricityBill);
  assert.equal(bills.reduce((a, b) => a + b, 0) <= 2552, true);
  for (const month of ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]) assert.equal(m(month).electricityStatus, "PAID", month);
  assert.deepEqual(m("2026-09").electricityPaidFrom.map((p) => p.month), ["2026-11"]);
  // August's ₹500 extra pays the older July bill; November's ₹2,552 then clears August to November.
  assert.deepEqual(m("2026-07").electricityPaidFrom, [{ month: "2026-08", amount: 500 }]);
  assert.deepEqual(m("2026-11").electricityAppliedTo.map((a) => a.month), ["2026-08", "2026-09", "2026-10", "2026-11"]);
  // December is the month in progress and not read yet: no bill until the meter is read.
  assert.deepEqual([m("2026-12").electricityStatus, m("2026-12").electricityBill, m("2026-12").electricityAwaitingReading], ["NONE", 0, true]);
  // Rent is untouched: the extra went to electricity, not to rent paid ahead (all of it was owed).
  assert.equal(m("2026-11").rentBalance, 0);
  assert.equal(l.totals.electricityBalance, Math.max(0, bills.reduce((a, b) => a + b, 0) - 2552));
});

test("the month in progress has no bill until its meter is read; a past unread month gets the default", () => {
  const plot = { id: "q", plotNumber: "102", tenantName: "Asha", active: true, monthlyRent: 10000, maintenanceAmount: 0, moveInDate: new Date("2026-08-01T00:00:00Z") };
  const rec = (month: string, curr: number): LedgerRecord => ({ unitId: "q", month, rentAmount: 10000, maintenanceAmount: 0, amountPaid: 10000, paymentStatus: "PAID", prevReading: 0, currReading: curr, electricityPaid: false });
  const l = buildLedgers([plot], [rec("2026-09", 0), rec("2026-10", 50), rec("2026-11", 0)], config, "2026-11").get("q")!;
  const m = (month: string) => l.months.find((x) => x.month === month)!;
  assert.deepEqual([m("2026-09").electricityBill > 0, m("2026-09").electricityDefault], [true, true]); // over and never read
  assert.deepEqual([m("2026-11").electricityBill, m("2026-11").electricityStatus, m("2026-11").electricityAwaitingReading], [0, "NONE", true]);
  // Once read, the month in progress is billed from its units.
  const read = buildLedgers([plot], [rec("2026-11", 80)], config, "2026-11").get("q")!;
  const nov = read.months.find((x) => x.month === "2026-11")!;
  assert.deepEqual([nov.electricityBill > 0, nov.electricityAwaitingReading, nov.electricityUnits], [true, false, 80]);
});
