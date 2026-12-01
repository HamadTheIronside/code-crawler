import { defineConfig } from "orval";

export default defineConfig({
  worker: {
    input: "./packages/protocol/openapi.yaml",
    output: { target: "./packages/protocol/client.ts", client: "fetch", mode: "single" },
  },
});
