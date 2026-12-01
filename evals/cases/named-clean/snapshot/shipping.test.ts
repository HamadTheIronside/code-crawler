import assert from "node:assert/strict";
import test from "node:test";
import { handling as quote } from "./shipping.ts";

test("the warehouse charges a fixed handling fee", () => {
  assert.equal(quote(2_000), 350);
});
