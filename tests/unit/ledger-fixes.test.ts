import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ELECTRICITY_CONFIG } from "../../src/lib/config";
import { isAwaitingReading } from "../../src/lib/electricity";
import { monthOfDate, isRentOverdue } from "../../src/lib/month";
import { buildPaymentHistory, type LedgerRecord } from "../../src/lib/paymentHistory";

const config = { ...DEFAULT_ELECTRICITY_CONFIG, highPlots: [], defaultStandard: 500 };
const unit = (moveIn: string) => ({ id: "u", plotNumber: "102", tenantName: "Asha", monthlyRent: 20000, maintenanceAmount: 0, moveInDate: new Date(`${moveIn}T00:00:00Z`) });
const rec = (month: string, rent: number, paid: number, prev = 0, curr = 0, electricityPaid = false): LedgerRecord => ({
  unitId: "u", month, rentAmount: rent, maintenanceAmount: 0, amountPaid: paid, paymentStatus: paid >= rent ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID",
  prevReading: prev, currReading: curr, electricityPaid,
});
const late = new Date("2026-12-20T00:00:00Z"); // well past the first-week payment window

test("money filed under the move-in month is rent paid ahead only, never also electricity", () => {
  // Moved in Jul 1: rent starts in August; ₹20,000 was filed under July (no rent due there).
  const l = buildPaymentHistory(unit("2026-07-01"), [rec("2026-07", 0, 20000), rec("2026-08", 20000, 0, 0, 50)], config, "2026-08", late);
  const jul = l.months.find((m) => m.month === "2026-07")!;
  const aug = l.months.find((m) => m.month === "2026-08")!;
  assert.equal(jul.overpayment, 0); // nothing taken for electricity
  assert.equal(jul.electricityBalance, 500); // July's default bill is still owed
  assert.deepEqual([aug.rentStatus, aug.rentBalance], ["PAID", 0]); // the ₹20,000 paid August's rent
  assert.equal(l.totals.rentPaid + l.totals.electricityPaid, 20000); // counted once
});

test("an extra payment clears unpaid rent before electricity, oldest month first", () => {
  // October short by ₹5,000; November pays ₹25,000. Electricity for Sep-Nov is owed too.
  const l = buildPaymentHistory(unit("2026-08-01"), [rec("2026-09", 20000, 20000, 0, 50), rec("2026-10", 20000, 15000, 50, 100), rec("2026-11", 20000, 25000, 100, 150)], config, "2026-11", late);
  const m = (month: string) => l.months.find((x) => x.month === month)!;
  assert.deepEqual([m("2026-10").rentStatus, m("2026-10").rentBalance], ["PAID", 0]); // cleared by November's payment
  assert.deepEqual([m("2026-11").rentStatus, m("2026-11").rentBalance], ["PAID", 0]);
  assert.equal(m("2026-11").overpayment, 0); // nothing left over for electricity
  assert.equal(l.totals.rentBalance, 0);
  assert.equal(l.totals.rentAdvance, 0);
  assert.ok(l.totals.electricityBalance > 0); // electricity is still owed, not silently paid from rent
});

test("a small extra after the rent is paid still goes to electricity", () => {
  const l = buildPaymentHistory(unit("2026-08-01"), [rec("2026-09", 20000, 20000, 0, 50), rec("2026-10", 20000, 20350, 50, 100)], config, "2026-10", late);
  const sep = l.months.find((x) => x.month === "2026-09")!;
  assert.deepEqual([sep.electricityStatus, sep.electricityPaidFrom], ["PAID", [{ month: "2026-10", amount: 350 }]]);
});

test("the month just ended waits for its reading through the 7th, then the default applies", () => {
  assert.equal(isAwaitingReading("2026-11", 0, new Date("2026-12-03T06:00:00Z")), true);
  assert.equal(isAwaitingReading("2026-11", 0, new Date("2026-12-08T06:00:00Z")), false);
  assert.equal(isAwaitingReading("2026-11", 150, new Date("2026-12-03T06:00:00Z")), false); // read: billed
  assert.equal(isAwaitingReading("2026-10", 0, new Date("2026-12-03T06:00:00Z")), false);
  const l = buildPaymentHistory(unit("2026-08-01"), [rec("2026-11", 20000, 0, 100, 0), rec("2026-12", 20000, 0)], config, "2026-12", new Date("2026-12-03T06:00:00Z"));
  const nov = l.months.find((x) => x.month === "2026-11")!;
  assert.deepEqual([nov.electricityBill, nov.electricityAwaitingReading], [0, true]);
});

test("months and the payment deadline follow India time, not the server's UTC clock", () => {
  assert.equal(monthOfDate(new Date("2026-12-31T19:00:00Z")), "2027-01"); // 00:30 IST on Jan 1
  assert.equal(monthOfDate(new Date("2026-12-31T18:00:00Z")), "2026-12"); // 23:30 IST on Dec 31
  assert.equal(isRentOverdue("2027-01", new Date("2027-01-07T18:00:00Z")), false); // 23:30 IST on the 7th
  assert.equal(isRentOverdue("2027-01", new Date("2027-01-07T19:00:00Z")), true); // 00:30 IST on the 8th
});
