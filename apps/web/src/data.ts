import { useEffect, useState } from "react";
import { getChanges } from "../../../packages/protocol/client.ts";

export async function result<R extends { status: number; data: unknown }>(request: Promise<R>): Promise<Extract<R, { status: 200 }>["data"]> {
  const response = await request;
  if (response.status !== 200) throw new Error((response.data as { error?: string })?.error ?? `Worker returned HTTP ${response.status}`);
  return response.data;
}

export function useRead<T>(scope: string, generation: number, load: (signal: AbortSignal) => Promise<T>): { data?: T; error?: string } {
  const [record, set] = useState<{ scope: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) set({ scope, data });
    }, e => {
      if (!controller.signal.aborted) set({ scope, error: e instanceof Error ? e.message : "Worker unavailable" });
    });
    return () => controller.abort();
  }, [scope, generation]);
  // An old request can resolve between rendering a new scope and effect cleanup.
  return record?.scope === scope ? record : {};
}

export function useChanges() {
  const [generation, set] = useState(0);
  const refresh = () => set(previous => previous + 1);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let since: string | undefined;
    async function next() {
      try {
        const { cursor } = await result(getChanges({ since }, { signal: controller.signal }));
        if (controller.signal.aborted) return;
        if (cursor !== since) refresh();
        since = cursor;
        timer = setTimeout(next, 0);
      } catch {
        if (!controller.signal.aborted) { refresh(); timer = setTimeout(next, 2000); }
      }
    }
    void next();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  return { generation, refresh };
}
