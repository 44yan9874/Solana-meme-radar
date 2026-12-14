import "server-only";

// The holder check itself lives in holdersCore.ts so the background jobs
// (which run outside Next.js) can use it too.
export { getTop10HolderPercent } from "./holdersCore";
