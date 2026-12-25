import { solveWorkerJob } from "@itagan/venue-seating";
self.onmessage = async ({ data }) =>
  self.postMessage(await solveWorkerJob(data));
