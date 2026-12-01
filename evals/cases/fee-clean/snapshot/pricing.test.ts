import assert from "node:assert/strict";
import test from "node:test";
import { fee } from "./pricing.ts";

test("the checkout charges a flat five dollars", () => {
  assert.equal(fee(10_000), 500);
});
