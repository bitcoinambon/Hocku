import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRate, parseInvoice, splitInvoice } from "../src/features/invoices/amounts.ts";

test("invoice parsing preserves six decimals and integer basis points", () => {
  assert.deepEqual(parseInvoice("100", "20", "").value, { amount: "100000000", bps: 2000, height: "0" });
  assert.deepEqual(parseInvoice(" 0.000001 ", "0.01", "123").value, { amount: "1", bps: 1, height: "123" });
  assert.equal(parseInvoice("9223372036854.775807", "100", "").value.amount, "9223372036854775807");
  for (const amount of ["0", "1e2", "-1", "1.0000001", "9223372036854.775808"]) {
    assert.ok(parseInvoice(amount, "20", "").errors.amount);
  }
  for (const rate of ["100.01", "1.234", "-1", "1%"]) assert.ok(parseInvoice("1", rate, "").errors.rate);
  for (const expiry of ["-1", "03", "3.1", "9223372036854775808"]) assert.ok(parseInvoice("1", "1", expiry).errors.expiry);
});

test("preview assigns all rounding remainder to spendable", () => {
  assert.deepEqual(splitInvoice("100000000", 2000), { reserve: "20000000", spendable: "80000000" });
  assert.deepEqual(splitInvoice("7", 2000), { reserve: "1", spendable: "6" });
  assert.deepEqual(splitInvoice("1", 0), { reserve: "0", spendable: "1" });
  assert.deepEqual(splitInvoice("1", 10000), { reserve: "1", spendable: "0" });
  assert.equal(formatRate(1001), "10.01%");
});
