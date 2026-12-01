import { parentPort, workerData } from "node:worker_threads";
import { snapshot } from "../git/snapshot.ts";
import { indexSource } from "./graph.ts";

parentPort!.postMessage(indexSource(snapshot(workerData.directory, workerData.revision)));
