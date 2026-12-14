import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { EarlyScanner } from "./early-scanner";
import { AlertFollowUps } from "./alert-followups";

// Listens to PumpPortal's free live feed for new Pump.fun coins and
// graduations, and saves them to the Supabase "launches" table.
// GitHub Actions starts this every ~5 minutes; each run listens for a
// little under 5 minutes, so together the runs cover almost all the time.

const FEED_URL = process.env.PUMPPORTAL_API_KEY
  ? `wss://pumpportal.fun/api/data?api-key=${process.env.PUMPPORTAL_API_KEY}`
  : "wss://pumpportal.fun/api/data";

const LISTEN_MS = Number(process.env.LISTEN_SECONDS || 270) * 1000;
const SAVE_EVERY_MS = 5_000;
const RECONNECT_WAIT_MS = 10_000;
// Clean-up: coins that never graduate are removed after 24 hours,
// graduated coins after 7 days, so the free database never fills up.
const KEEP_NEW_MS = 24 * 60 * 60 * 1000;
const KEEP_GRADUATED_MS = 7 * 24 * 60 * 60 * 1000;
// DRY_RUN=true: only print what arrives, save nothing.
const DRY_RUN = process.env.DRY_RUN === "true";
// How often the early-alert scanner looks at the newest coins.
const EARLY_SCAN_EVERY_MS = 60_000;

type FeedMessage = {
  txType?: string;
  mint?: string;
  signature?: string;
  traderPublicKey?: string;
  name?: string;
  symbol?: string;
  uri?: string;
  pool?: string;
  solAmount?: number;
  marketCapSol?: number;
  message?: string;
  errors?: string;
};

type NewCoinRow = {
  mint: string;
  name: string | null;
  symbol: string | null;
  creator: string | null;
  uri: string | null;
  signature: string | null;
  pool: string | null;
  initial_buy_sol: number | null;
  market_cap_sol: number | null;
  status: "NEW";
  created_at: string;
};

type GraduationRow = {
  mint: string;
  status: "GRADUATED";
  graduated_at: string;
  pool: string | null;
};

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!DRY_RUN && (!url || !key)) {
  throw new Error("Missing Supabase environment variables");
}

const supabase =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

const early = supabase && !DRY_RUN ? new EarlyScanner(supabase) : null;
const followUps = supabase && !DRY_RUN ? new AlertFollowUps(supabase) : null;

const pendingNew = new Map<string, NewCoinRow>();
const pendingGraduations = new Map<string, GraduationRow>();
const stats = {
  newCoins: 0,
  graduations: 0,
  saveErrors: 0,
  connections: 0,
  otherMessages: 0,
};
let shownNewSample = false;
let shownGraduationSample = false;

function numberOrNull(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown, maxLength = 200) {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : null;
}

function handleMessage(raw: string) {
  let msg: FeedMessage;
  try {
    msg = JSON.parse(raw);
  } catch {
    stats.otherMessages++;
    return;
  }

  const mint = textOrNull(msg.mint, 64);
  const now = new Date().toISOString();

  if (msg.txType === "create" && mint) {
    if (!shownNewSample) {
      console.log("Sample new coin message:", raw.slice(0, 500));
      shownNewSample = true;
    }
    stats.newCoins++;
    pendingNew.set(mint, {
      mint,
      name: textOrNull(msg.name),
      symbol: textOrNull(msg.symbol, 40),
      creator: textOrNull(msg.traderPublicKey, 64),
      uri: textOrNull(msg.uri, 500),
      signature: textOrNull(msg.signature, 120),
      pool: textOrNull(msg.pool, 40),
      initial_buy_sol: numberOrNull(msg.solAmount),
      market_cap_sol: numberOrNull(msg.marketCapSol),
      status: "NEW",
      created_at: now,
    });
    return;
  }

  if (msg.txType === "migrate" && mint) {
    if (!shownGraduationSample) {
      console.log("Sample graduation message:", raw.slice(0, 500));
      shownGraduationSample = true;
    }
    stats.graduations++;
    pendingGraduations.set(mint, {
      mint,
      status: "GRADUATED",
      graduated_at: now,
      pool: textOrNull(msg.pool, 40),
    });
    return;
  }

  // Subscription confirmations, errors, anything unexpected.
  stats.otherMessages++;
  if (stats.otherMessages <= 5) {
    console.log("Feed message:", raw.slice(0, 300));
  }
}

async function savePending() {
  if (DRY_RUN || !supabase) {
    pendingNew.clear();
    pendingGraduations.clear();
    return;
  }

  if (pendingNew.size > 0) {
    const rows = [...pendingNew.values()];
    pendingNew.clear();
    // Never overwrite a coin we already have (it may have graduated).
    const { error } = await supabase
      .from("launches")
      .upsert(rows, { onConflict: "mint", ignoreDuplicates: true });
    if (error) {
      stats.saveErrors++;
      console.error("Saving new coins failed:", error.message);
    }
  }

  if (pendingGraduations.size > 0) {
    const rows = [...pendingGraduations.values()];
    pendingGraduations.clear();
    // Only the graduation columns are updated; the rest is kept.
    const { error } = await supabase
      .from("launches")
      .upsert(rows, { onConflict: "mint" });
    if (error) {
      stats.saveErrors++;
      console.error("Saving graduations failed:", error.message);
    }
  }
}

function listen(until: number): Promise<void> {
  return new Promise((resolve) => {
    let finished = false;
    let socket: WebSocket | null = null;
    let saveTimer: ReturnType<typeof setInterval> | null = null;

    let earlyTimer: ReturnType<typeof setInterval> | null = null;

    const finish = async () => {
      if (finished) return;
      finished = true;
      if (saveTimer) clearInterval(saveTimer);
      if (earlyTimer) clearInterval(earlyTimer);
      socket?.close();
      await savePending();
      resolve();
    };

    const connect = () => {
      if (finished || Date.now() >= until) return;
      stats.connections++;
      console.log(`Connecting to live feed (attempt ${stats.connections})`);
      const ws = new WebSocket(FEED_URL);
      socket = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ method: "subscribeNewToken" }));
        ws.send(JSON.stringify({ method: "subscribeMigration" }));
      };
      ws.onmessage = (event) => handleMessage(String(event.data));
      ws.onerror = () => console.error("Live feed error");
      ws.onclose = () => {
        if (finished) return;
        console.log("Live feed closed; reconnecting shortly");
        // Wait before reconnecting so we never hammer the feed.
        setTimeout(connect, RECONNECT_WAIT_MS);
      };
    };

    saveTimer = setInterval(() => {
      savePending().catch((error) => {
        stats.saveErrors++;
        console.error("Save failed:", error);
      });
    }, SAVE_EVERY_MS);

    // Early alerts: every minute, look at coins 2-30 minutes old.
    if (early) {
      let scanning = false;
      const runEarly = async () => {
        if (scanning || finished) return;
        scanning = true;
        try {
          await early.scan();
        } catch (error) {
          console.error("Early scan failed:", error instanceof Error ? error.message : error);
        }
        try {
          await followUps?.run();
        } catch (error) {
          console.error("Follow-ups failed:", error instanceof Error ? error.message : error);
        } finally {
          scanning = false;
        }
      };
      setTimeout(runEarly, 15_000);
      earlyTimer = setInterval(runEarly, EARLY_SCAN_EVERY_MS);
    }

    setTimeout(finish, Math.max(0, until - Date.now()));
    connect();
  });
}

async function cleanUp() {
  if (DRY_RUN || !supabase) return;
  const now = Date.now();

  const { error: newError } = await supabase
    .from("launches")
    .delete()
    .eq("status", "NEW")
    .lt("created_at", new Date(now - KEEP_NEW_MS).toISOString());
  if (newError) console.error("Clean-up of old new coins failed:", newError.message);

  const { error: gradError } = await supabase
    .from("launches")
    .delete()
    .eq("status", "GRADUATED")
    .lt("graduated_at", new Date(now - KEEP_GRADUATED_MS).toISOString());
  if (gradError) console.error("Clean-up of old graduations failed:", gradError.message);
}

async function main() {
  console.log(
    `Listening for ${LISTEN_MS / 1000}s${DRY_RUN ? " (dry run: nothing is saved)" : ""}`
  );
  await listen(Date.now() + LISTEN_MS);
  await cleanUp();

  console.log("New coins seen:", stats.newCoins);
  console.log("Graduations seen:", stats.graduations);
  console.log("Feed connections:", stats.connections);
  console.log("Save errors:", stats.saveErrors);
  if (early) {
    console.log(
      `Early scans: ${early.stats.scans}, coins looked at: ${early.stats.candidates}, ` +
        `passed gates: ${early.stats.passedGates}, blocked for insiders: ${early.stats.blockedInsiders}, ` +
        `blocked by rug check: ${early.stats.blockedRug}, ` +
        `early alerts: ${early.stats.alerts}`
    );
  }
  if (followUps) {
    console.log(
      `Follow-ups: ${followUps.stats.checks} checks, ${followUps.stats.milestones} milestone message(s), ` +
        `${followUps.stats.warnings} warning(s)`
    );
  }

  if (stats.newCoins === 0) {
    // No coins in ~5 minutes means the feed is broken, not quiet.
    console.error("No new coins received - the live feed may be down");
    process.exitCode = 1;
  }
  if (stats.saveErrors > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    // Close any leftover connections so the job ends on time.
    setTimeout(() => process.exit(), 1000).unref();
  });
