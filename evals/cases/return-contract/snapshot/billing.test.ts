import assert from "node:assert/strict";
import test from "node:test";
import { quote } from "./billing.ts";

test("the quoted value is 1200 cents", () => {
  assert.deepEqual(Object.values(quote()), [1200]);
});
