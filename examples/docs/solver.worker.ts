import { solveWorkerJob } from "@itagan/venue-engine/seating";
self.onmessage = async ({ data }) =>
  self.postMessage(await solveWorkerJob(data));
