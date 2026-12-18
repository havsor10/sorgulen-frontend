const test = require("node:test");
const assert = require("node:assert/strict");
const { grossIntervalSeconds, intervalSeconds, calculateEstimatedAmount } = require("../admin/work-order-time");
const { summarizeOrder } = require("../admin/customer-ledger");

test("admin ledger and timer display use the same net time and rounded invoice basis", () => {
  const durations = [212, 360, 284, 395];
  const order = { status: "stopped", pricingMode: "hourly", hourlyRate: 400,
    workIntervals: durations.map((duration, index) => ({
      source: "manual", durationSeconds: duration * 60, hourlyRateSnapshot: 400,
      breakMinutes: index === 1 || index === 3 ? 30 : 0,
    })),
    equipment: [{ pricingMode: "fixed", item: "ATV", amount: 1200 }, { pricingMode: "fixed", item: "Motorsag", amount: 350 }, { pricingMode: "fixed", item: "Stropper", amount: 150 }],
    materials: [{item: "Olje", quantity: 1, unitPrice: 100}, {item: "Bensin", quantity: 1, unitPrice: 200}] };
  const ledger = summarizeOrder(order);
  assert.equal(grossIntervalSeconds(order.workIntervals[1]), 21600);
  assert.equal(intervalSeconds(order.workIntervals[1]), 19800);
  assert.equal(ledger.totalSeconds, 19*3600 + 51*60);
  assert.equal(ledger.workAmount, 7939.99);
  assert.equal(calculateEstimatedAmount(order), 7939.99);
  assert.equal(ledger.estimate, 9939.99);
  assert.equal(ledger.equipmentBillable, 1700);
});
