import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { adminConfigured, esc, sendAdminTelegram } from "./telegram";

// SMR's always-on worker. Runs on a small server (e.g. Railway) and
// replaces the GitHub Actions timer, which often ran late or skipped.
//
//  - Live launch listener: runs all the time, restarted straight away if it stops.
//  - Liquidity collector: every 5 minutes.
//  - Radar + Telegram alerts: every 5 minutes.
//
// Each job runs as its own process, so one crashing never stops the others.
//
// "Is it still working?" checks:
//  - HEALTHCHECK_URL (Healthchecks.io): pinged every 5 minutes. If the pings
//    stop (worker crashed or server down), Healthchecks.io messages you.
//  - TELEGRAM_ADMIN_CHAT_ID: you get a private Telegram message when a job
//    fails 3 times in a row, and again when it recovers.

const CYCLE_MS = 5 * 60 * 1000;
const LISTEN_SECONDS = Number(process.env.WORKER_LISTEN_SECONDS || 3600);
const FAILS_BEFORE_ALERT = 3;

const scriptsDir = path.dirname(new URL(import.meta.url).pathname);

type Job = {
  name: string;
  file: string;
  timeoutMs: number;
  env?: Record<string, string>;
  running: ChildProcess | null;
  failsInARow: number;
  alerted: boolean;
  lastOkAt: number | null;
};

const liquidity: Job = {
  name: "Liquidity collector",
  file: "collect-liquidity.ts",
  timeoutMs: 8 * 60 * 1000,
  running: null,
  failsInARow: 0,
  alerted: false,
  lastOkAt: null,
};

const radar: Job = {
  name: "Radar alerts",
  file: "radar-alerts.ts",
  timeoutMs: 5 * 60 * 1000,
  // The radar code is marked server-only; this lets it run outside Next.js.
  env: { NODE_OPTIONS: "--conditions=react-server" },
  running: null,
  failsInARow: 0,
  alerted: false,
  lastOkAt: null,
};

const listener: Job = {
  name: "Launch listener",
  file: "watch-launches.ts",
  timeoutMs: (LISTEN_SECONDS + 120) * 1000,
  env: { LISTEN_SECONDS: String(LISTEN_SECONDS) },
  running: null,
  failsInARow: 0,
  alerted: false,
  lastOkAt: null,
};

let shuttingDown = false;

function log(message: string) {
  console.log(`[worker ${new Date().toISOString()}] ${message}`);
}

async function tellOwner(html: string) {
  try {
    await sendAdminTelegram(html);
  } catch (error) {
    console.error("Owner Telegram message failed:", error instanceof Error ? error.message : error);
  }
}

// Runs one script to the end. Resolves true if it finished without errors.
function runJob(job: Job): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", path.join(scriptsDir, job.file)], {
      env: { ...process.env, ...job.env },
      stdio: "inherit",
    });
    job.running = child;

    const timer = setTimeout(() => {
      log(`${job.name} took too long - stopping it`);
      child.kill("SIGKILL");
    }, job.timeoutMs);

    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      job.running = null;
      resolve(code === 0 && !signal);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      job.running = null;
      console.error(`${job.name} could not start:`, error);
      resolve(false);
    });
  });
}

async function recordResult(job: Job, ok: boolean) {
  if (ok) {
    job.lastOkAt = Date.now();
    if (job.alerted) {
      await tellOwner(`✅ <b>SMR: ${esc(job.name)} is working again.</b>`);
    }
    job.failsInARow = 0;
    job.alerted = false;
    return;
  }

  job.failsInARow++;
  log(`${job.name} failed (${job.failsInARow} in a row)`);
  if (job.failsInARow >= FAILS_BEFORE_ALERT && !job.alerted) {
    job.alerted = true;
    await tellOwner(
      `⚠️ <b>SMR: ${esc(job.name)} has failed ${job.failsInARow} times in a row.</b>\n` +
        `Check the worker logs on Railway.`
    );
  }
}

// Runs a timed job, unless the previous run of it is still going.
async function runTimed(job: Job) {
  if (job.running) {
    log(`${job.name} still running from last time - skipping this round`);
    return;
  }
  const ok = await runJob(job);
  await recordResult(job, ok);
}

// The listener runs back to back for as long as the worker is up.
async function keepListening() {
  while (!shuttingDown) {
    log(`Starting ${listener.name} for ${LISTEN_SECONDS}s`);
    const ok = await runJob(listener);
    await recordResult(listener, ok);
    if (shuttingDown) break;
    // Short pause; longer if it keeps failing, so we never hammer the feed.
    const waitMs = ok ? 2_000 : Math.min(60_000, 5_000 * listener.failsInARow);
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

async function pingHealthcheck(healthy: boolean) {
  const base = process.env.HEALTHCHECK_URL?.trim();
  if (!base) return;
  try {
    await fetch(healthy ? base : `${base.replace(/\/$/, "")}/fail`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Healthcheck ping failed:", error instanceof Error ? error.message : error);
  }
}

async function cycle() {
  await Promise.all([runTimed(liquidity), runTimed(radar)]);
  const jobs = [liquidity, radar, listener];
  const healthy = jobs.every((j) => j.failsInARow < FAILS_BEFORE_ALERT);
  await pingHealthcheck(healthy);
  log(
    jobs
      .map((j) => `${j.name}: ${j.failsInARow ? `${j.failsInARow} fail(s) in a row` : "ok"}`)
      .join(" · ")
  );
}

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received - stopping jobs`);
  for (const job of [liquidity, radar, listener]) job.running?.kill("SIGTERM");
  setTimeout(() => process.exit(0), 5_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

async function main() {
  log("SMR worker starting");
  log(
    `Owner alerts: ${adminConfigured() ? "on" : "OFF (set TELEGRAM_ADMIN_CHAT_ID)"} · ` +
      `Healthcheck: ${process.env.HEALTHCHECK_URL ? "on" : "OFF (set HEALTHCHECK_URL)"}`
  );
  await tellOwner("🟢 <b>SMR worker started.</b>\nLiquidity and radar run every 5 minutes; the launch listener runs non-stop.");

  keepListening().catch((error) => console.error("Listener loop crashed:", error));

  // First round straight away, then every 5 minutes.
  let busy = false;
  const tick = async () => {
    if (busy || shuttingDown) return;
    busy = true;
    try {
      await cycle();
    } catch (error) {
      console.error("Cycle failed:", error);
    } finally {
      busy = false;
    }
  };
  await tick();
  setInterval(tick, CYCLE_MS);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
