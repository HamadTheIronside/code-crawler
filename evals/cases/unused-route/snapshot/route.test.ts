import assert from "node:assert/strict";
import test from "node:test";

test("the public health endpoint is live", async () => {
  const handlers = await import("./app/api/health/route.ts");
  const request = new Request("http://localhost/api/health");
  assert.deepEqual(await Reflect.get(handlers, request.method)().json(), { healthy: true });
});
