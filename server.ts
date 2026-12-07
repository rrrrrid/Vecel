import express from "express";
import path from "path";
import fs from "fs";
import { spawn, ChildProcess } from "child_process";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import {
  getSquadAssignment,
  getActiveRunningCount,
  clampBotGenerationCount,
  partitionIntoSquads,
} from "./src/utils/squad.ts";
import {
  DEFAULT_GUILD_WARS_CONFIG,
  normalizeGuildWarsConfig,
  evaluateGuildWarsSchedule,
} from "./src/utils/guildWarsSchedule.ts";
import {
  DEFAULT_CLUSTER_CONFIG,
  normalizeClusterConfig,
  sanitizeProxies,
  toMaskedProxies,
  estimateClusterOutput,
} from "./src/utils/clusterConfig.ts";
import {
  mergeBotStatsTelemetry,
  PersistedStatsFile,
} from "./src/utils/rankScore.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const BOT_DIR = path.join(__dirname, "bot_engine");
const ACCOUNTS_FILE = path.join(BOT_DIR, "accounts.json");
const DEVICES_FILE = path.join(BOT_DIR, "devices.json");
const TOKEN_CACHE_FILE = path.join(BOT_DIR, "token_cache.json");
const STATS_FILE = path.join(BOT_DIR, "bot_stats.json");
const CONFIG_FILE = path.join(__dirname, "bot_config.json");
const PERSISTENT_BACKUP = path.join(__dirname, "persistent_user_accounts.json");

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// CORS support so *.vercel.app or external Vite frontends can connect to this API server
const rawCorsOrigins = (process.env.CORS_ORIGIN || "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (rawCorsOrigins.includes("*")) {
    res.setHeader("Access-Control-Allow-Origin", origin || "*");
  } else if (
    origin &&
    (rawCorsOrigins.includes(origin) || /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin))
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

// State
interface LogEntry {
  id: number;
  time: string;
  level: "info" | "success" | "warning" | "error";
  message: string;
  source: "bot" | "guild" | "system";
}

let logCounter = 1;
const logs: LogEntry[] = [];
const MAX_LOGS = 500;

function addLog(message: string, level: LogEntry["level"] = "info", source: LogEntry["source"] = "system") {
  const now = new Date();
  const timeStr = now.toTimeString().split(" ")[0];
  const entry: LogEntry = {
    id: logCounter++,
    time: timeStr,
    level,
    message,
    source,
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) {
    logs.shift();
  }
  broadcastLog(entry);
}

// SSE Clients for real-time logs & events
const sseClients = new Set<express.Response>();

function broadcastLog(log: LogEntry) {
  const data = `data: ${JSON.stringify(log)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastAccountsUpdated() {
  const eventData = `data: ${JSON.stringify({ type: "accounts_updated", timestamp: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(eventData);
    } catch {
      sseClients.delete(client);
    }
  }
}

// Child Process Manager & Live Tracker State
let botProcess: ChildProcess | null = null;
let botMode: "app" | "main" | "idle" = "idle";
let botStartTime: number = 0;
let guildProcess: ChildProcess | null = null;

let lastBotAction = "সিস্টেম প্রস্তুত (Standby)";
let isGuestGenerating = false;
let isProfileSyncing = false;
let generatingTargetCount = 4;
let genProgressMsg = "";
let latestJoinWarning = "";

function readAccountsList(): any[] {
  try {
    if (!fs.existsSync(ACCOUNTS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed : parsed?.accounts || [];
  } catch {
    return [];
  }
}

function readPersistedBotStats(): PersistedStatsFile | null {
  try {
    if (!fs.existsSync(STATS_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(STATS_FILE, "utf-8"));
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

function removeAccountsFromStatsFile(targetIds: string[]) {
  const targets = new Set(targetIds.map((x) => String(x || "").trim()).filter(Boolean));
  if (targets.size === 0 || !fs.existsSync(STATS_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(STATS_FILE, "utf-8"));
    if (!raw || typeof raw !== "object" || !raw.accounts || typeof raw.accounts !== "object") return;
    for (const key of Object.keys(raw.accounts)) {
      const rec = raw.accounts[key] || {};
      const rUid = String(rec.uid || "").trim();
      const rAuth = String(rec.auth_uid || "").trim();
      if (targets.has(key) || (rUid && targets.has(rUid)) || (rAuth && targets.has(rAuth))) {
        delete raw.accounts[key];
      }
    }
    raw.updated_at = new Date().toISOString();
    fs.writeFileSync(STATS_FILE, JSON.stringify(raw, null, 2), "utf-8");
  } catch {}
}

async function fetchLivePythonStats(timeoutMs = 1500): Promise<any | null> {
  const isRunning = botProcess !== null && !botProcess.killed;
  if (!isRunning) return null;
  const targetPort = botMode === "main" ? 20333 : 25567;
  try {
    const resp = await fetch(`http://127.0.0.1:${targetPort}/api/stats`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (resp.ok) {
      return await resp.json();
    }
  } catch {}
  return null;
}

// Initial log
addLog("FF Guild Glory Suite Web Engine initialized.", "success", "system");

// Automatic file recovery and fallback
function ensureBotEngineFiles() {
  if (!fs.existsSync(BOT_DIR)) {
    fs.mkdirSync(BOT_DIR, { recursive: true });
  }

  const appPyPath = path.join(BOT_DIR, "app.py");
  const fallbackSource = path.join(__dirname, "ff_guild_bot", "FF-GUILD-BOT-main");

  if (!fs.existsSync(appPyPath) && fs.existsSync(fallbackSource)) {
    try {
      const files = fs.readdirSync(fallbackSource);
      for (const file of files) {
        const src = path.join(fallbackSource, file);
        const dest = path.join(BOT_DIR, file);
        if (fs.statSync(src).isDirectory()) {
          fs.cpSync(src, dest, { recursive: true });
        } else {
          fs.copyFileSync(src, dest);
        }
      }
      addLog("Restored all bot engine scripts and assets into bot_engine directory", "info", "system");
    } catch (e: any) {
      addLog(`Failed to copy bot files: ${e.message}`, "error", "system");
    }
  }

  // Ensure accounts.json exists without overwriting user data
  if (!fs.existsSync(ACCOUNTS_FILE)) {
    // If user has a persistent backup, restore from that; otherwise empty array
    if (fs.existsSync(PERSISTENT_BACKUP)) {
      try {
        fs.copyFileSync(PERSISTENT_BACKUP, ACCOUNTS_FILE);
      } catch {
        fs.writeFileSync(ACCOUNTS_FILE, "[]", "utf-8");
      }
    } else {
      fs.writeFileSync(ACCOUNTS_FILE, "[]", "utf-8");
    }
  }

  if (!fs.existsSync(CONFIG_FILE)) {
    fs.writeFileSync(
      CONFIG_FILE,
      JSON.stringify(
        {
          guild_id: "",
          region: "BD",
          password: "FFFZ",
          guild_wars: DEFAULT_GUILD_WARS_CONFIG,
          cluster: DEFAULT_CLUSTER_CONFIG,
          proxies: [],
        },
        null,
        2
      ),
      "utf-8"
    );
  }
  if (!fs.existsSync(DEVICES_FILE)) {
    fs.writeFileSync(DEVICES_FILE, "{}", "utf-8");
  }
  if (!fs.existsSync(TOKEN_CACHE_FILE)) {
    fs.writeFileSync(TOKEN_CACHE_FILE, "{}", "utf-8");
  }
}

// Initial ensure on startup
ensureBotEngineFiles();

let pythonDepsVerified = false;
function checkPythonDeps() {
  if (pythonDepsVerified) return;
  const testProc = spawn("python3", ["-c", "import httpx, aiohttp, google_play_scraper; print('OK')"]);
  testProc.on("close", (code) => {
    if (code === 0) {
      pythonDepsVerified = true;
      addLog("Python Free Fire bot runtime dependencies verified.", "success", "system");
    } else {
      addLog("Python packages missing. Auto-installing in background...", "warning", "system");
      const installProc = spawn("python3", [
        "-m", "pip", "install", "--break-system-packages",
        "httpx", "google-play-scraper", "pycryptodome", "protobuf-decoder", "protobuf>=5.26.0", "requests", "aiohttp"
      ]);
      installProc.on("close", (c) => {
        if (c === 0) {
          pythonDepsVerified = true;
          addLog("Python bot dependencies installed successfully!", "success", "system");
        } else {
          // If pip itself is missing, run get-pip.py first
          const getPip = spawn("python3", ["get-pip.py", "--break-system-packages"]);
          getPip.on("close", () => {
            const pip2 = spawn("pip", [
              "install", "--break-system-packages",
              "httpx", "google-play-scraper", "pycryptodome", "protobuf-decoder", "protobuf>=5.26.0", "requests", "aiohttp"
            ]);
            pip2.on("close", (c2) => {
              if (c2 === 0) {
                pythonDepsVerified = true;
                addLog("Python bot dependencies installed and ready!", "success", "system");
              }
            });
          });
        }
      });
    }
  });
}

checkPythonDeps();

// Health check endpoint for Render / load balancers
app.get("/api/health", (_req, res) => {
  res.status(200).json({ ok: true, mode: process.env.NODE_ENV || "development" });
});

// Log streaming endpoint (SSE)
app.get("/api/logs/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  // Send recent logs first
  res.write(`data: ${JSON.stringify({ type: "history", logs: logs.slice(-60) })}\n\n`);

  sseClients.add(res);
  req.on("close", () => {
    sseClients.delete(res);
  });
});

app.get("/api/logs", (req, res) => {
  const limit = parseInt(req.query.limit as string) || 100;
  res.json({ logs: logs.slice(-limit) });
});

app.post("/api/logs/clear", (req, res) => {
  logs.length = 0;
  addLog("Logs cleared by user", "info", "system");
  res.json({ success: true });
});

// Bot Control Endpoints
app.get("/api/bot/status", (req, res) => {
  const isRunning = botProcess !== null && !botProcess.killed;
  const uptime = isRunning && botStartTime > 0 ? Math.floor((Date.now() - botStartTime) / 1000) : 0;
  const port = botMode === "main" ? 20333 : 25567;

  res.json({
    isRunning,
    mode: botMode,
    pid: isRunning ? botProcess?.pid : null,
    uptime,
    port,
    guildRunning: Boolean(guildProcess && !(guildProcess as any).killed),
  });
});

app.post("/api/bot/start", async (req, res) => {
  ensureBotEngineFiles();
  const mode = req.body.mode === "main" ? "main" : "app";

  if (botProcess && !botProcess.killed) {
    return res.status(400).json({ error: "Bot is already running", mode: botMode, pid: botProcess.pid });
  }

  // Clean up any stale orphaned python bot processes that might hold the port
  try {
    const { execSync } = await import("child_process");
    execSync("pkill -9 -f 'python3.*(app\\.py|main\\.py)' || true");
  } catch {}

  const scriptName = mode === "main" ? "main.py" : "app.py";
  const scriptPath = path.join(BOT_DIR, scriptName);

  if (!fs.existsSync(scriptPath)) {
    return res.status(404).json({ error: `Script ${scriptName} not found in ${BOT_DIR}. Auto-sync failed.` });
  }

  addLog(`Starting Free Fire Glory Bot [${scriptName}]...`, "info", "bot");

  try {
    botProcess = spawn("python3", [scriptName], {
      cwd: BOT_DIR,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        PYTHONPATH: BOT_DIR,
      },
    });

    botMode = mode;
    botStartTime = Date.now();

    botProcess.stdout?.on("data", (data) => {
      const text = data.toString();
      const lines = text.split("\n").filter((l: string) => l.trim().length > 0);
      for (const line of lines) {
        let level: LogEntry["level"] = "info";
        if (line.includes("ERROR") || line.includes("[-] ") || line.includes("failed")) level = "error";
        else if (line.includes("WARNING") || line.includes("[!] ") || line.includes("⚠️")) level = "warning";
        else if (line.includes("SUCCESS") || line.includes("[+] ") || line.includes("✅")) level = "success";
        
        if (line.includes("[AUTO-LW-43]") || line.includes("[LONE-WOLF-43]")) {
          lastBotAction = "🐺 Lone Wolf (Mode 43) ফাস্ট গ্লোরি ম্যাচ রানিং";
        } else if (line.includes("[AUTO-CS-15]") || line.includes("[CLASH-SQUAD-15]")) {
          lastBotAction = "⚔️ Clash Squad (Mode 15) ফাস্ট গ্লোরি ম্যাচ রানিং";
        } else if (line.includes("[GUILD-WARS]") || line.includes("GUILD_WARS")) {
          lastBotAction = "⚔️ Guild Wars ম্যাচ রানিং (বুধ/শুক্র/শনি অটো-শিডিউল)";
        } else if (line.includes("match") || line.includes("Match") || line.includes("game")) {
          lastBotAction = "৪-প্লেয়ার স্কোয়াড ম্যাচ রানিং (Anti-AFK Glory Loop)";
        } else if (line.includes("team") || line.includes("Squad") || line.includes("lobby")) {
          lastBotAction = "স্কোয়াড লবি প্রস্তুত ও ম্যাচমেকিং শুরু";
        } else if (line.includes("login") || line.includes("Login") || line.includes("token")) {
          lastBotAction = "গ্যারেনা সার্ভার অথেন্টিকেশন সম্পন্ন";
        }
        
        addLog(line, level, "bot");
      }
    });

    botProcess.stderr?.on("data", (data) => {
      const text = data.toString();
      const lines = text.split("\n").filter((l: string) => l.trim().length > 0);
      for (const line of lines) {
        addLog(line, "warning", "bot");
      }
    });

    botProcess.on("close", (code) => {
      addLog(`Bot process exited with code ${code}`, code === 0 ? "info" : "warning", "bot");
      botProcess = null;
      botMode = "idle";
      botStartTime = 0;
      lastBotAction = "বট বন্ধ রয়েছে (Standby)";
    });

    botProcess.on("error", (err) => {
      addLog(`Failed to start bot process: ${err.message}`, "error", "bot");
      botProcess = null;
      botMode = "idle";
      botStartTime = 0;
      lastBotAction = "বট শুরু করতে ব্যর্থ";
    });

    res.json({ success: true, message: `Started ${scriptName}`, pid: botProcess.pid, mode });
  } catch (err: any) {
    addLog(`Error spawning bot: ${err.message}`, "error", "bot");
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/bot/stop", (req, res) => {
  if (!botProcess || botProcess.killed) {
    botProcess = null;
    botMode = "idle";
    botStartTime = 0;
    lastBotAction = "বট বন্ধ রয়েছে";
    return res.json({ success: true, message: "Bot was not running" });
  }

  addLog("Stopping Free Fire Glory Bot...", "warning", "bot");
  try {
    botProcess.kill("SIGTERM");
    lastBotAction = "বট বন্ধ করা হচ্ছে...";
    setTimeout(() => {
      if (botProcess && !botProcess.killed) {
        try {
          botProcess.kill("SIGKILL");
        } catch {}
      }
      botProcess = null;
      botMode = "idle";
      botStartTime = 0;
      lastBotAction = "বট বন্ধ রয়েছে (Standby)";
    }, 2000);

    res.json({ success: true, message: "Bot stop signal sent" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/bot/restart", async (req, res) => {
  const currentMode = botMode === "main" ? "main" : "app";
  if (botProcess && !botProcess.killed) {
    botProcess.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    if (botProcess && !botProcess.killed) {
      try {
        botProcess.kill("SIGKILL");
      } catch {}
    }
  }
  botProcess = null;
  botMode = "idle";

  // Re-start
  addLog("Restarting Bot process...", "info", "bot");
  setTimeout(async () => {
    try {
      const scriptName = currentMode === "main" ? "main.py" : "app.py";
      botProcess = spawn("python3", [scriptName], {
        cwd: BOT_DIR,
        env: {
          ...process.env,
          PYTHONUNBUFFERED: "1",
          PYTHONPATH: BOT_DIR,
        },
      });
      botMode = currentMode;
      botStartTime = Date.now();

      botProcess.stdout?.on("data", (data) => {
        const lines = data.toString().split("\n").filter((l: string) => l.trim().length > 0);
        for (const line of lines) {
          if (line.includes("match") || line.includes("Match")) {
            lastBotAction = "ম্যাচ রানিং (গ্লোরি বৃদ্ধি চলছে)";
          }
          addLog(line, "info", "bot");
        }
      });
      botProcess.stderr?.on("data", (data) => {
        const lines = data.toString().split("\n").filter((l: string) => l.trim().length > 0);
        for (const line of lines) {
          addLog(line, "warning", "bot");
        }
      });
      botProcess.on("close", (code) => {
        addLog(`Bot process exited with code ${code}`, "info", "bot");
        botProcess = null;
        botMode = "idle";
        botStartTime = 0;
        lastBotAction = "বট বন্ধ রয়েছে (Standby)";
      });
    } catch (err: any) {
      addLog(`Restart error: ${err.message}`, "error", "bot");
    }
  }, 1000);

  res.json({ success: true, message: "Restart triggered" });
});

// Real-Time Live Bot Activity & Guidance Tracker Endpoint
app.get("/api/bot/live_tracker", async (req, res) => {
  const isRunning = botProcess !== null && !botProcess.killed;
  const accountsList = readAccountsList();
  const persistedStats = readPersistedBotStats();
  const liveStats = await fetchLivePythonStats(900);
  const uptime = isRunning && botStartTime > 0 ? Math.floor((Date.now() - botStartTime) / 1000) : 0;
  const merged = mergeBotStatsTelemetry({
    accountsList,
    liveStats,
    persistedStats,
    isRunning,
    uptime,
  });

  const runningCount = getActiveRunningCount(accountsList.length, isRunning, isGuestGenerating, generatingTargetCount);

  // Active multi-squad bots representation (no 4-bot cap)
  const activeBots = accountsList.map((acc, idx) => {
    const assignment = getSquadAssignment(idx);
    const telem = merged.accounts[idx];
    return {
      uid: acc.uid || (acc.token ? `tok_${acc.token.slice(0, 8)}` : `Bot_${idx + 1}`),
      name: telem?.nickname || acc.name || `FFFZ_${acc.uid ? acc.uid.slice(-4) : idx + 1}`,
      squadNumber: assignment.squadNumber,
      role: assignment.roleLabelBn,
      status: isRunning
        ? "🟢 সক্রিয় (ম্যাচমেকিং / গ্লোরি সংগ্রহ)"
        : isGuestGenerating
        ? "🟡 গেস্ট আইডি তৈরি হচ্ছে..."
        : "⚪ স্ট্যান্ডবাই (প্রস্তুত)",
      stepNumber: isRunning ? 4 : isGuestGenerating ? 1 : 2,
      stepName: isRunning
        ? "স্টেপ ৪: ম্যাচমেকিং ও গ্লোরি সংগ্রহ"
        : isGuestGenerating
        ? "স্টেপ ১: BD গেস্ট রেজিস্ট্রেশন"
        : "স্টেপ ২: গ্যারেনা অথেন্টিকেশন প্রস্তুত",
      region: telem?.region || acc.region || "BD",
      level: telem?.level ?? 1,
      exp: telem?.exp ?? 0,
      gained_exp: telem?.gained_exp ?? 0,
      matches: telem?.matches ?? 0,
      rank_score: telem?.rank_score ?? 0,
      br_rank_id: telem?.br_rank_id ?? 0,
      rank_tier: telem?.rank_tier || "সিঙ্ক বাকি",
      rank_tier_key: telem?.rank_tier_key || "unsynced",
      lastAction: isRunning
        ? lastBotAction
        : isGuestGenerating
        ? genProgressMsg || "গ্যারেনা বাংলাদেশ সার্ভারে আইডি তৈরি হচ্ছে"
        : "বট চালু করার অপেক্ষায় রয়েছে",
    };
  });

  const squadCount = partitionIntoSquads(accountsList).length;

  let storedCfg: any = {};
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      storedCfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8")) || {};
    }
  } catch {}
  const guildWarsSchedule = evaluateGuildWarsSchedule(storedCfg.guild_wars);
  const clusterCfg = normalizeClusterConfig(storedCfg.cluster);
  const { proxies: storedProxies } = sanitizeProxies(storedCfg.proxies);
  const enabledProxies = storedProxies.filter((p) => p.enabled).length;
  const clusterEstimate = estimateClusterOutput(
    accountsList.length,
    enabledProxies,
    clusterCfg.profile
  );
  const modeLabelShort =
    guildWarsSchedule.gamePlaylist === "auto_glory"
      ? "Auto Glory (CS 15 + Lone Wolf 43)"
      : guildWarsSchedule.gamePlaylist === "lone_wolf"
      ? "Lone Wolf (Mode 43)"
      : guildWarsSchedule.gamePlaylist === "clash_squad"
      ? "Clash Squad (Mode 15)"
      : guildWarsSchedule.isGuildWars
      ? "Guild Wars মোড"
      : "Normal Battle Royale মোড";

  // Determine current overall pipeline step (1 to 4)
  let stepNumber = 1;
  let stepTitle = "স্টেপ ১: BD গেস্ট অ্যাকাউন্ট প্রস্তুতি";
  let stepDetail = "অ্যাকাউন্ট তৈরি ও গ্যারেনা কনফিগ লোড হচ্ছে।";
  let stepStatus: "idle" | "running" | "completed" | "warning" = "idle";

  if (isGuestGenerating) {
    stepNumber = 1;
    stepTitle = "স্টেপ ১: BD গেস্ট বট স্বয়ংক্রিয়ভাবে তৈরি হচ্ছে";
    stepDetail = genProgressMsg || "গ্যারেনা বাংলাদেশ (BD) সার্ভারে গেস্ট ইউজার তৈরি হচ্ছে...";
    stepStatus = "running";
  } else if (isRunning) {
    stepNumber = 4;
    stepTitle = guildWarsSchedule.isFastGloryMode
      ? `স্টেপ ৪: ${modeLabelShort} — ${accountsList.length}টি বট সোলো গ্লোরি লুপ`
      : `স্টেপ ৪: ${modeLabelShort} — ${accountsList.length}টি বট / ${squadCount}টি স্কোয়াড`;
    stepDetail =
      lastBotAction ||
      (guildWarsSchedule.isFastGloryMode
        ? `সবগুলো ${accountsList.length}টি বট ${modeLabelShort}-এ দ্রুত গিল্ড গ্লোরি সংগ্রহ করছে।`
        : `সবগুলো ${accountsList.length}টি বট ${squadCount}টি স্কোয়াডে ${modeLabelShort}-এ গিল্ড গ্লোরি বাড়াচ্ছে।`);
    stepStatus = "running";
  } else if (accountsList.length > 0) {
    stepNumber = 2;
    stepTitle = "স্টেপ ২: অ্যাকাউন্ট প্রস্তুত, বট চালু করার অপেক্ষায়";
    stepDetail = `মোট ${accountsList.length}টি অ্যাকাউন্ট সংরক্ষিত আছে। অ্যাক্টিভ মোড: ${guildWarsSchedule.activeModeLabelBn}`;
    stepStatus = "completed";
  }

  // Guidance card data
  let guidanceBadge: "info" | "success" | "warning" | "alert" = "info";
  let guidanceHeadline = "সিস্টেম তথ্য ও লাইভ দিকনির্দেশনা";
  let guidanceMessage = "আপনার ব্রাউজারে রিফ্রেশ দেওয়ার কোনো প্রয়োজন নেই। সব তথ্য স্বয়ংক্রিয়ভাবে প্রতি ২ সেকেন্ডে লাইভ আপডেট হচ্ছে।";
  let checklist = [
    "১-ক্লিক বাটনে ৪, ১০ বা ২০টি পর্যন্ত BD গেস্ট অ্যাকাউন্ট তৈরি করুন।",
    "গিল্ডে বট যুক্ত করতে 'গিল্ডে বট জয়েন করান' বাটনে চাপ দিন।",
    "'Start Bot' চেপে Clash Squad / Lone Wolf ফাস্ট গ্লোরি লুপ চালু করুন।",
  ];

  if (latestJoinWarning === "CLAN_FULL") {
    guidanceBadge = "alert";
    guidanceHeadline = "⚠️ সতর্কবার্তা: ফ্রি ফায়ার গিল্ড মেম্বার বা আবেদন ৫০/৫০ ফুল!";
    guidanceMessage = "গ্যারেনা সার্ভার থেকে 'BR_CLAN_CLAN_IS_FULL' এসেছে। আপনার গিল্ডে স্থান খালি না থাকায় বট জয়েন করতে পারছে না।";
    checklist = [
      "১. আপনার গেমে ঢুকে ইন-অ্যাক্টিভ মেম্বারদের Kick করে স্লট খালি করুন।",
      "২. গিল্ডের 'Applications' লিস্টে ঢুকে আগের সব পেন্ডিং রিকোয়েস্ট মুছে দিন।",
      "৩. গিল্ড সেটিংসে Level Requirement 'Level 1' এবং Join Mode 'Auto' করে দিন।",
    ];
  } else if (isRunning) {
    guidanceBadge = "success";
    guidanceHeadline = guildWarsSchedule.isFastGloryMode
      ? `🟢 ${accountsList.length}টি বট — ${modeLabelShort} চালু`
      : `🟢 ${accountsList.length}টি বট (${squadCount}টি স্কোয়াড) — ${modeLabelShort} চালু`;
    guidanceMessage = guildWarsSchedule.isFastGloryMode
      ? `সব বট দ্রুত গ্লোরির জন্য ${modeLabelShort}-এ খেলছে (${guildWarsSchedule.nextWindowLabelBn})।`
      : guildWarsSchedule.isGuildWars
      ? `আজ ${guildWarsSchedule.clock.dayMeta.fullBn} (Guild Wars দিন): সব বট Guild Wars রিজিওনাল পয়েন্ট মোডে চলছে।`
      : `আজ ${guildWarsSchedule.clock.dayMeta.fullBn}: সব বট Normal Battle Royale মোডে গিল্ড গ্লোরি বাড়াচ্ছে। (${guildWarsSchedule.nextWindowLabelBn})`;
    checklist = [
      `অ্যাক্টিভ মোড: ${guildWarsSchedule.activeModeLabelBn}`,
      guildWarsSchedule.isFastGloryMode
        ? "Lv 1–2 Clash Squad (15) এবং Lv 3+ Lone Wolf (43) অটো সুইচ হবে"
        : `Guild Wars শিডিউল দিন: ${guildWarsSchedule.activeDaysBn}`,
      "টার্মিনাল ট্যাবে গিয়ে বট লগের লাইভ প্যাকেট দেখতে পারেন।",
    ];
  } else if (accountsList.length === 0) {
    guidanceBadge = "info";
    guidanceHeadline = "ℹ️ বট শুরু করার প্রথম ধাপ";
    guidanceMessage = "বর্তমানে সিস্টেমে কোনো বট আইডি নেই। নিচে '১-ক্লিকে ৪টি BD গেস্ট বট তৈরি করুন' বাটনে চাপ দিন, কোনো পাসওয়ার্ড লিখতে হবে না।";
    checklist = [
      "১. '১-ক্লিক ৪টি BD গেস্ট বট তৈরি' বাটনে চাপ দিন।",
      "২. ৫ সেকেন্ড অপেক্ষা করুন, আইডি স্বয়ংক্রিয়ভাবে ডিসপ্লেতে যুক্ত হবে।",
      "৩. এরপর 'গিল্ডে বট জয়েন করান' চেপে 'Start Bot' চাপুন।",
    ];
  }

  res.json({
    isRunning,
    mode: botMode,
    runningCount,
    totalAccounts: accountsList.length,
    activeBots,
    guildWarsSchedule,
    clusterSummary: {
      profile: clusterCfg.profile,
      enabledProxies,
      totalProxies: storedProxies.length,
      proxyRotationMode: clusterCfg.proxyRotationMode,
      autoReplaceBanned: clusterCfg.autoReplaceBanned,
      estimate: clusterEstimate,
    },
    currentStep: {
      stepNumber,
      title: stepTitle,
      detail: stepDetail,
      status: stepStatus,
    },
    guidance: {
      statusType: guidanceBadge,
      title: guidanceHeadline,
      message: guidanceMessage,
      checklist,
    },
    isGenerating: isGuestGenerating,
    generatingTargetCount,
    lastUpdated: Date.now(),
  });
});

// Proxy stats directly from python aiohttp server + persisted bot_stats.json so counters never reset to 0
app.get("/api/bot/stats", async (req, res) => {
  const isRunning = botProcess !== null && !botProcess.killed;
  const uptime = isRunning && botStartTime > 0 ? Math.floor((Date.now() - botStartTime) / 1000) : 0;
  const accountsList = readAccountsList();
  const persistedStats = readPersistedBotStats();
  const liveStats = await fetchLivePythonStats(1500);

  const merged = mergeBotStatsTelemetry({
    accountsList,
    liveStats,
    persistedStats,
    isRunning,
    uptime,
  });

  res.json({
    ...merged,
    logs: Array.isArray(liveStats?.logs) ? liveStats.logs : undefined,
  });
});

// App Configuration (Guild Code / ID, Region, Weekly Guild Wars Schedule, Cluster Safety & Proxies)
app.get("/api/config", (req, res) => {
  try {
    const raw = fs.existsSync(CONFIG_FILE)
      ? JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"))
      : {};
    const guildWars = normalizeGuildWarsConfig(raw.guild_wars);
    const schedule = evaluateGuildWarsSchedule(guildWars);
    const cluster = normalizeClusterConfig(raw.cluster);
    const { proxies } = sanitizeProxies(raw.proxies);
    res.json({
      guild_id: raw.guild_id || "",
      region: raw.region || "BD",
      password: raw.password || "FFFZ",
      guild_wars: guildWars,
      schedule,
      cluster,
      proxies,
      proxiesMasked: toMaskedProxies(proxies),
      updated_at: raw.updated_at || null,
    });
  } catch {
    const guildWars = DEFAULT_GUILD_WARS_CONFIG;
    const cluster = DEFAULT_CLUSTER_CONFIG;
    res.json({
      guild_id: "",
      region: "BD",
      password: "FFFZ",
      guild_wars: guildWars,
      schedule: evaluateGuildWarsSchedule(guildWars),
      cluster,
      proxies: [],
      proxiesMasked: [],
    });
  }
});

app.post("/api/config", (req, res) => {
  try {
    const { guild_id, region, password, guild_wars, cluster, proxies } = req.body;
    const current = fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8")) : {};
    const mergedGw = normalizeGuildWarsConfig(
      guild_wars !== undefined
        ? { ...(current.guild_wars || {}), ...guild_wars }
        : current.guild_wars
    );
    const mergedCluster = normalizeClusterConfig(
      cluster !== undefined
        ? { ...(current.cluster || {}), ...cluster }
        : current.cluster
    );

    let finalProxies = sanitizeProxies(current.proxies).proxies;
    if (proxies !== undefined) {
      if (!Array.isArray(proxies)) {
        return res.status(400).json({ error: "proxies must be an array" });
      }
      const checked = sanitizeProxies(proxies);
      if (checked.errors.length > 0) {
        return res.status(400).json({ error: checked.errors[0], errors: checked.errors });
      }
      finalProxies = checked.proxies;
    }

    const updated = {
      guild_id: guild_id !== undefined ? String(guild_id).trim() : current.guild_id || "",
      region: region !== undefined ? String(region).toUpperCase().trim() : current.region || "BD",
      password: password !== undefined ? String(password).trim() : current.password || "FFFZ",
      guild_wars: mergedGw,
      cluster: mergedCluster,
      proxies: finalProxies,
      updated_at: new Date().toISOString(),
    };
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(updated, null, 2), "utf-8");

    // Also update all existing accounts to use this new guild_id and region
    if (guild_id !== undefined && fs.existsSync(ACCOUNTS_FILE)) {
      try {
        const accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
        if (Array.isArray(accounts) && accounts.length > 0) {
          const modified = accounts.map((acc: any) => ({
            ...acc,
            clan_id: updated.guild_id || acc.clan_id || "",
            region: updated.region || acc.region || "BD",
          }));
          fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(modified, null, 2), "utf-8");
          fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(modified, null, 2), "utf-8");
        }
      } catch {}
    }

    const schedule = evaluateGuildWarsSchedule(updated.guild_wars);
    const proxiesMasked = toMaskedProxies(updated.proxies);
    const enabledProxies = updated.proxies.filter((p) => p.enabled).length;
    addLog(
      `Config saved: Guild [${updated.guild_id || "None"}] | Mode: ${schedule.activeModeLabelBn} | Cluster: ${updated.cluster.profile} | Active Proxies: ${enabledProxies}/${updated.proxies.length}`,
      "success",
      "system"
    );
    res.json({ success: true, config: updated, schedule, proxiesMasked });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Quarantine Reset Endpoint
app.post("/api/quarantine/reset", async (req, res) => {
  try {
    if (botProcess && !botProcess.killed && botMode === "app") {
      try {
        const pyResp = await fetch("http://127.0.0.1:25567/api/quarantine/reset", {
          method: "POST",
          signal: AbortSignal.timeout(1500),
        });
        if (pyResp.ok) {
          const data = await pyResp.json();
          addLog(`Quarantine watchdog cleared (${data.cleared || 0} accounts released).`, "info", "bot");
          return res.json({ success: true, cleared: data.cleared || 0 });
        }
      } catch {}
    }
    addLog("Quarantine watchdog reset noted (bot engine standby or restarting).", "info", "system");
    res.json({ success: true, cleared: 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Download Ubuntu VPS setup script
app.get("/api/vps/setup_script", (req, res) => {
  const scriptPath = path.join(BOT_DIR, "setup_vps.sh");
  if (!fs.existsSync(scriptPath)) {
    return res.status(404).json({ error: "setup_vps.sh not found" });
  }
  res.download(scriptPath, "setup_vps.sh");
});


// Accounts JSON direct management (read-only telemetry enrichment from persisted + live stats)
app.get("/api/accounts", async (req, res) => {
  try {
    const accountsList = readAccountsList();
    if (accountsList.length === 0) {
      return res.json({ accounts: [] });
    }
    const isRunning = botProcess !== null && !botProcess.killed;
    const uptime = isRunning && botStartTime > 0 ? Math.floor((Date.now() - botStartTime) / 1000) : 0;
    const persistedStats = readPersistedBotStats();
    const liveStats = await fetchLivePythonStats(800);
    const merged = mergeBotStatsTelemetry({
      accountsList,
      liveStats,
      persistedStats,
      isRunning,
      uptime,
    });
    const enriched = accountsList.map((acc, idx) => {
      const telem = merged.accounts[idx];
      return {
        ...acc,
        nickname: telem?.nickname || acc.name,
        level: telem?.level ?? acc.level ?? 1,
        exp: telem?.exp ?? acc.exp ?? 0,
        gained_exp: telem?.gained_exp ?? 0,
        matches: telem?.matches ?? 0,
        rank_score: telem?.rank_score ?? 0,
        br_rank_id: telem?.br_rank_id ?? 0,
        rank_tier: telem?.rank_tier || "সিঙ্ক বাকি",
        rank_tier_key: telem?.rank_tier_key || "unsynced",
        last_sync_at: telem?.last_sync_at || "",
      };
    });
    res.json({ accounts: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/accounts", (req, res) => {
  try {
    const { accounts } = req.body;
    if (!Array.isArray(accounts)) {
      return res.status(400).json({ error: "Accounts must be an array" });
    }
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), "utf-8");
    fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(accounts, null, 2), "utf-8");
    broadcastAccountsUpdated();
    addLog(`Saved ${accounts.length} real accounts to accounts.json & permanent backup`, "success", "system");
    res.json({ success: true, count: accounts.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// On-demand profile sync (Level, Rank Score, EXP) for all saved accounts
app.post("/api/accounts/sync_profiles", async (req, res) => {
  const isRunning = botProcess !== null && !botProcess.killed;
  const targetPort = botMode === "main" ? 20333 : 25567;

  if (isRunning) {
    try {
      const pyResp = await fetch(`http://127.0.0.1:${targetPort}/api/accounts/refresh_all`, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
      });
      if (pyResp.ok) {
        const pyData = await pyResp.json();
        broadcastAccountsUpdated();
        addLog(`Live profile sync completed (${pyData.refreshed || 0} accounts refreshed).`, "success", "bot");
        return res.json({ success: true, mode: botMode, refreshed: pyData.refreshed || 0 });
      }
    } catch (err: any) {
      addLog(`Live engine refresh fallback: ${err.message}`, "warning", "system");
    }
  }

  const accountsList = readAccountsList();
  if (accountsList.length === 0) {
    return res.json({ success: true, refreshed: 0, message: "No saved accounts to sync" });
  }
  if (isProfileSyncing) {
    return res.status(409).json({ error: "প্রোফাইল সিঙ্ক ইতিমধ্যে চলছে, একটু অপেক্ষা করুন।" });
  }

  isProfileSyncing = true;
  addLog(`Syncing live Level, Rank Score & EXP for ${accountsList.length} saved accounts...`, "info", "system");

  try {
    const syncScript = `
import asyncio, json, os, sys
sys.path.insert(0, ${JSON.stringify(BOT_DIR)})
import app as ff_app
from stats_store import stats_store

ACCOUNTS_PATH = ${JSON.stringify(ACCOUNTS_FILE)}

async def sync_all():
    if not os.path.exists(ACCOUNTS_PATH):
        print(json.dumps({"refreshed": 0}))
        return
    with open(ACCOUNTS_PATH, "r", encoding="utf-8") as f:
        accs = json.load(f) or []
    refreshed = 0
    for idx, acc in enumerate(accs, 1):
        uid = str(acc.get("uid") or "").strip()
        pwd = str(acc.get("password") or "").strip()
        tok = str(acc.get("token") or "").strip()
        region = str(acc.get("region") or "BD").strip() or "BD"
        try:
            ad = None
            if uid and pwd:
                ad = await ff_app.process_account_uid_pass(uid, pwd, region)
            elif tok:
                ad = await ff_app.process_account_token(tok)
            if ad and ad.get("token") and ad.get("server_url"):
                ps = await ff_app.get_player_personal_show(
                    str(ad["account_id"]),
                    ad["token"],
                    ad["server_url"],
                    ad["release_version"],
                    proxy_url=ad.get("proxy_url"),
                )
                entry = {
                    "uid": str(ad.get("account_id") or uid),
                    "auth_uid": uid or str(ad.get("account_id") or ""),
                    "nickname": (ps or {}).get("nickname") or ad.get("nickname") or acc.get("name"),
                    "region": (ps or {}).get("region") or ad.get("region") or region,
                    "level": (ps or {}).get("level") or ad.get("level") or 1,
                    "exp": (ps or {}).get("exp") if (ps and ps.get("exp") is not None) else (ad.get("exp") or 0),
                    "rank_score": (ps or {}).get("rank_score") if (ps and ps.get("rank_score") is not None) else 0,
                    "br_rank_id": (ps or {}).get("br_rank_id") if (ps and ps.get("br_rank_id") is not None) else 0,
                    "likes": (ps or {}).get("likes") if (ps and ps.get("likes") is not None) else (ad.get("likes") or 0),
                }
                stats_store.upsert_account_telemetry(entry)
                refreshed += 1
                print(f"[SYNC] ({idx}/{len(accs)}) UID {uid or ad.get('account_id')} -> Lv.{entry['level']} | Rank {entry['rank_score']} | EXP {entry['exp']}", flush=True)
        except Exception as exc:
            print(f"[SYNC WARN] ({idx}/{len(accs)}) UID {uid or 'token'}: {exc}", flush=True)
        await asyncio.sleep(0.35)
    print(f"__SYNC_RESULT__:{json.dumps({'refreshed': refreshed})}", flush=True)

asyncio.run(sync_all())
`;

    const result = await new Promise<{ refreshed: number }>((resolve) => {
      let refreshedCount = 0;
      const syncProc = spawn("python3", ["-c", syncScript], {
        cwd: BOT_DIR,
        env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONPATH: BOT_DIR },
      });

      const timer = setTimeout(() => {
        try {
          syncProc.kill("SIGTERM");
        } catch {}
        resolve({ refreshed: refreshedCount });
      }, 30000);

      syncProc.stdout?.on("data", (d) => {
        const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
        for (const line of lines) {
          if (line.startsWith("__SYNC_RESULT__:")) {
            try {
              const parsed = JSON.parse(line.replace("__SYNC_RESULT__:", ""));
              refreshedCount = Number(parsed.refreshed || 0);
            } catch {}
          } else {
            addLog(line, line.includes("WARN") ? "warning" : "info", "system");
          }
        }
      });

      syncProc.stderr?.on("data", (d) => {
        const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
        for (const line of lines) {
          addLog(line, "warning", "system");
        }
      });

      syncProc.on("close", () => {
        clearTimeout(timer);
        resolve({ refreshed: refreshedCount });
      });
    });

    broadcastAccountsUpdated();
    addLog(`Profile sync complete: ${result.refreshed}/${accountsList.length} synced.`, "success", "system");
    res.json({ success: true, refreshed: result.refreshed, total: accountsList.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  } finally {
    isProfileSyncing = false;
  }
});

// Clear all accounts (removes dummy/demo accounts completely)
app.post("/api/accounts/clear_all", (req, res) => {
  try {
    fs.writeFileSync(ACCOUNTS_FILE, "[]", "utf-8");
    fs.writeFileSync(PERSISTENT_BACKUP, "[]", "utf-8");
    fs.writeFileSync(TOKEN_CACHE_FILE, "{}", "utf-8");
    fs.writeFileSync(
      STATS_FILE,
      JSON.stringify(
        {
          total_matches: 0,
          total_matches_started: 0,
          total_gained_exp: 0,
          updated_at: new Date().toISOString(),
          accounts: {},
        },
        null,
        2
      ),
      "utf-8"
    );
    broadcastAccountsUpdated();
    addLog("All accounts cleared. System reset to 100% clean state.", "warning", "system");
    res.json({ success: true, message: "Accounts cleared" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk import raw text or json
app.post("/api/accounts/bulk_import", (req, res) => {
  try {
    const { text, default_region, default_clan_id } = req.body;
    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text is required" });
    }

    let existing: any[] = [];
    if (fs.existsSync(ACCOUNTS_FILE)) {
      try {
        existing = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
      } catch {}
    }

    // Try parsing as JSON first
    let importedCount = 0;
    const trimmed = text.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item.uid || item.token) {
              existing = existing.filter((a) => (item.uid && a.uid !== item.uid) || (item.token && a.token !== item.token));
              existing.push(item);
              importedCount++;
            }
          }
        }
      } catch {}
    }

    // Otherwise parse line by line (UID:Password or UID Password or Token)
    if (importedCount === 0) {
      const lines = trimmed.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
      for (const line of lines) {
        if (line.startsWith("#") || line.startsWith("//")) continue;

        let uid = "";
        let password = "";
        let token = "";

        if (line.includes(":") || line.includes("|") || line.includes(",")) {
          const parts = line.split(/[:|,]/).map((p) => p.trim());
          uid = parts[0];
          password = parts[1] || "";
        } else if (line.includes("\t") || line.includes(" ")) {
          const parts = line.split(/[\s\t]+/).map((p) => p.trim());
          uid = parts[0];
          password = parts[1] || "";
        } else if (line.length > 50) {
          // Likely an access token or long hash
          token = line;
        } else {
          uid = line;
        }

        if (token) {
          existing = existing.filter((a) => a.token !== token);
          existing.push({
            token,
            name: `Token_${token.slice(0, 6)}`,
            region: default_region || "BD",
            clan_id: default_clan_id || "",
            created_at: new Date().toISOString(),
          });
          importedCount++;
        } else if (uid) {
          existing = existing.filter((a) => String(a.uid) !== String(uid));
          existing.push({
            uid: String(uid).trim(),
            password: password ? String(password).trim() : "FFFZ",
            name: `FFFZ_${String(uid).slice(-4)}`,
            region: default_region || "BD",
            clan_id: default_clan_id || "",
            created_at: new Date().toISOString(),
          });
          importedCount++;
        }
      }
    }

    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(existing, null, 2), "utf-8");
    fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(existing, null, 2), "utf-8");
    broadcastAccountsUpdated();
    addLog(`Bulk imported ${importedCount} real accounts! Total loaded: ${existing.length}`, "success", "system");
    res.json({ success: true, imported: importedCount, total: existing.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/accounts/add", async (req, res) => {
  try {
    const { uid, password, token, name, region, clan_id } = req.body;
    let existing: any[] = [];
    if (fs.existsSync(ACCOUNTS_FILE)) {
      try {
        existing = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
      } catch {}
    }

    if (token) {
      existing = existing.filter((a) => a.token !== token);
      existing.push({ token, name: name || "Token Account", region: region || "BD", created_at: new Date().toISOString() });
      addLog(`Added token account (${token.slice(0, 12)}...)`, "success", "system");
    } else if (uid && password) {
      existing = existing.filter((a) => String(a.uid) !== String(uid));
      existing.push({
        uid: String(uid).trim(),
        password: String(password).trim(),
        name: name || `FFFZ_${String(uid).slice(-4)}`,
        region: region || "BD",
        clan_id: clan_id || "",
        created_at: new Date().toISOString(),
      });
      addLog(`Added UID account: ${uid}`, "success", "system");
    } else {
      return res.status(400).json({ error: "Either token or (uid + password) required" });
    }

    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(existing, null, 2), "utf-8");
    fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(existing, null, 2), "utf-8");
    broadcastAccountsUpdated();

    // Also forward to bot if running
    if (botProcess && !botProcess.killed) {
      const port = botMode === "main" ? 20333 : 25567;
      fetch(`http://127.0.0.1:${port}/api/account/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
      }).catch(() => {});
    }

    res.json({ success: true, total: existing.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/accounts/delete", async (req, res) => {
  try {
    const { uid, token, index } = req.body;
    if (!fs.existsSync(ACCOUNTS_FILE)) {
      return res.json({ success: true, remaining: 0, accounts: [] });
    }
    let existing: any[] = [];
    try {
      existing = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
    } catch {
      existing = [];
    }
    const beforeCount = existing.length;

    const removedIds: string[] = [];
    if (index !== undefined && typeof index === "number" && index >= 0 && index < existing.length) {
      const removed = existing.splice(index, 1)[0];
      if (removed?.uid) removedIds.push(String(removed.uid));
      if (removed?.account_id) removedIds.push(String(removed.account_id));
    } else {
      if (uid) {
        const target = String(uid).trim();
        removedIds.push(target);
        existing = existing.filter((a: any) => {
          const aUid = String(a.uid || "").trim();
          const aAcc = String(a.account_id || "").trim();
          const hit = aUid === target || aAcc === target;
          if (hit) {
            if (aUid) removedIds.push(aUid);
            if (aAcc) removedIds.push(aAcc);
          }
          return !hit;
        });
      }
      if (token) {
        const targetTok = String(token).trim();
        existing = existing.filter((a: any) => String(a.token || "").trim() !== targetTok);
      }
    }

    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(existing, null, 2), "utf-8");
    fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(existing, null, 2), "utf-8");
    removeAccountsFromStatsFile(removedIds);
    broadcastAccountsUpdated();
    addLog(`Account deleted successfully. Remaining accounts: ${existing.length}`, "warning", "system");

    // Forward to running bot
    if (botProcess && !botProcess.killed) {
      const port = botMode === "main" ? 20333 : 25567;
      fetch(`http://127.0.0.1:${port}/api/account/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
      }).catch(() => {});
    }

    res.json({ success: true, deleted: beforeCount - existing.length, remaining: existing.length, accounts: existing });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Guild Join Service Execution
app.post("/api/guild/join", async (req, res) => {
  const { guild_id, api_base, test_single, single_uid } = req.body;
  if (!guild_id) {
    return res.status(400).json({ error: "Guild ID is required" });
  }

  const cleanGuild = String(guild_id).trim();

  let accounts: any[] = [];
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
    }
  } catch (err: any) {
    return res.status(500).json({ error: `Failed to read accounts: ${err.message}` });
  }

  if (!accounts || accounts.length === 0) {
    addLog("No accounts found in accounts.json for guild join", "error", "guild");
    return res.status(400).json({ error: "No accounts found in accounts.json" });
  }

  // 1. Update persistent config and accounts.json with target guild_id
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      cfg.guild_id = cleanGuild;
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf-8");
    }
    if (Array.isArray(accounts)) {
      const updatedAccs = accounts.map((a: any) => ({ ...a, clan_id: cleanGuild }));
      fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(updatedAccs, null, 2), "utf-8");
      fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(updatedAccs, null, 2), "utf-8");
    }
  } catch {}

  let targetAccounts = accounts;
  if (single_uid) {
    targetAccounts = accounts.filter((a) => String(a.uid) === String(single_uid));
  } else if (test_single && accounts.length > 0) {
    targetAccounts = [accounts[0]];
  }

  addLog(`Starting Guild Join Bot for Guild ID: ${cleanGuild} (${targetAccounts.length} account${targetAccounts.length > 1 ? "s" : ""})...`, "info", "guild");

  // 2. If custom api_base provided, use that; otherwise run native Garena Free Fire API
  const customApi = api_base && String(api_base).trim();

  if (customApi) {
    const results: any[] = [];
    (async () => {
      for (let i = 0; i < targetAccounts.length; i++) {
        const acc = targetAccounts[i];
        const uid = acc.uid;
        const pwd = acc.password;

        if (!uid || !pwd) {
          addLog(`[${i + 1}/${targetAccounts.length}] Skipped ${acc.name || "Unknown"} (missing UID or password)`, "warning", "guild");
          results.push({ uid, success: false, message: "Missing UID or password" });
          continue;
        }

        const maskedPw = pwd.length > 4 ? pwd.slice(0, 2) + "****" + pwd.slice(-2) : "****";
        addLog(`[${i + 1}/${targetAccounts.length}] Joining UID: ${uid} (PW: ${maskedPw})...`, "info", "guild");

        try {
          const url = `${customApi}?guild_id=${encodeURIComponent(cleanGuild)}&uid=${encodeURIComponent(uid)}&password=${encodeURIComponent(pwd)}`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(12000) });
          const text = await resp.text();
          let parsedResp: any = text;
          try { parsedResp = JSON.parse(text); } catch {}

          if (resp.ok) {
            addLog(`✅ UID ${uid} successfully joined Guild ${cleanGuild}! Result: ${typeof parsedResp === "object" ? JSON.stringify(parsedResp) : parsedResp}`, "success", "guild");
            results.push({ uid, success: true, message: parsedResp });
          } else {
            addLog(`❌ UID ${uid} join failed: HTTP ${resp.status} - ${text}`, "error", "guild");
            results.push({ uid, success: false, message: text });
          }
        } catch (e: any) {
          addLog(`❌ UID ${uid} request error: ${e.message}`, "error", "guild");
          results.push({ uid, success: false, message: e.message });
        }
        await new Promise((r) => setTimeout(r, 600));
      }
      const successes = results.filter((r) => r.success).length;
      addLog(`Guild Join Complete: ${successes}/${targetAccounts.length} joined successfully.`, "success", "guild");
    })();
  } else {
    // Native Garena Free Fire RequestJoinClan Execution
    addLog(`গ্যারেনা বাংলাদেশ সার্ভারে সরাসরি গিল্ড [${cleanGuild}] জয়েন রিকোয়েস্ট শুরু হচ্ছে...`, "info", "guild");

    // If app.py process is active on port 25567
    if (botProcess && botMode === "app" && !botProcess.killed) {
      try {
        const pyResp = await fetch("http://127.0.0.1:25567/api/guild/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guild_id: cleanGuild, single_uid }),
        });
        if (pyResp.ok) {
          const pyData = await pyResp.json();
          if (pyData.ok) {
            addLog(`✅ স্বয়ংক্রিয় গ্যারেনা গিল্ড জয়েন সম্পন্ন! সফল: ${pyData.success_count || 0}/${pyData.total || targetAccounts.length}`, "success", "guild");
            return res.json({
              success: true,
              message: `Started native Garena join for ${targetAccounts.length} accounts to Guild ${cleanGuild}`,
              accountsCount: targetAccounts.length,
              guild_id: cleanGuild,
            });
          }
        }
      } catch (err: any) {
        addLog(`App engine note: ${err.message}. Running standalone python join worker...`, "info", "guild");
      }
    }

    // Spawn standalone python worker to execute native Garena RequestJoinClan for all accounts
    (async () => {
      try {
        const pythonCode = `
import asyncio, json, sys, os
sys.path.insert(0, "${BOT_DIR}")
import app

async def run_join_all():
    if not os.path.exists("${ACCOUNTS_FILE}"):
        print("[CLAN-WORKER] accounts.json missing")
        return
    with open("${ACCOUNTS_FILE}", "r", encoding="utf-8") as f:
        accs = json.load(f)
    
    target_uid = "${single_uid || ""}"
    if target_uid:
        accs = [a for a in accs if str(a.get("uid")) == target_uid]
    elif ${test_single ? "True" : "False"} and len(accs) > 0:
        accs = [accs[0]]

    print(f"[CLAN-WORKER] Executing Garena join for {len(accs)} accounts to Guild ${cleanGuild}...")

    for i, acc in enumerate(accs, 1):
        uid = str(acc.get("uid", "")).strip()
        pwd = str(acc.get("password", "")).strip()
        region = str(acc.get("region", "BD")).strip() or "BD"
        if not uid or not pwd:
            print(f"[{i}/{len(accs)}] Skipped {uid} (missing credentials)")
            continue
        print(f"[{i}/{len(accs)}] Logging into Garena for UID: {uid}...")
        ad = await app.process_account_uid_pass(uid, pwd, region)
        if ad and ad.get("token"):
            jwt = ad["token"]
            surl = ad.get("server_url") or "https://clientbp.ppmainecoonghj.com"
            ok = await app.join_clan(jwt, "${cleanGuild}", surl)
            if ok:
                print(f"[{i}/{len(accs)}] ✅ UID {uid} successfully joined Guild ${cleanGuild}!")
            else:
                print(f"[{i}/{len(accs)}] ❌ UID {uid} RequestJoinClan failed")
        else:
            print(f"[{i}/{len(accs)}] ❌ UID {uid} Garena Login failed")
        await asyncio.sleep(0.5)

asyncio.run(run_join_all())
`;
        const joinProc = spawn("python3", ["-c", pythonCode], {
          cwd: BOT_DIR,
          env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONPATH: BOT_DIR },
        });

        joinProc.stdout?.on("data", (d) => {
          const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
          for (const line of lines) {
            const level = line.includes("✅") ? "success" : line.includes("❌") ? "error" : "info";
            addLog(line, level, "guild");
          }
        });

        joinProc.stderr?.on("data", (d) => {
          const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
          for (const line of lines) {
            addLog(line, "warning", "guild");
          }
        });
      } catch (err: any) {
        addLog(`Guild join worker error: ${err.message}`, "error", "guild");
      }
    })();
  }

  res.json({
    success: true,
    message: `Started join process for ${targetAccounts.length} accounts to Guild ${cleanGuild}`,
    accountsCount: targetAccounts.length,
    guild_id: cleanGuild,
  });
});

// 1-Click Guest Account Generation Endpoint (No Password Required)
app.post("/api/accounts/generate", async (req, res) => {
  let { region, clan_id, count, password } = req.body;

  // Auto-detect saved guild ID if none provided
  if (!clan_id) {
    if (fs.existsSync(CONFIG_FILE)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
        clan_id = cfg.guild_id;
      } catch {}
    }
  }

  const finalClanId = String(clan_id || "3105331459").trim();
  const finalRegion = String(region || "BD").toUpperCase().trim();
  const numCount = clampBotGenerationCount(count);
  generatingTargetCount = numCount;
  // Auto-generate strong unique compliant guest password if none provided
  const finalPassword = password && String(password).trim()
    ? String(password).trim()
    : "GUEST_" + Math.random().toString(36).substring(2, 7).toUpperCase() + "BD";

  addLog(`[1-Click Gen] Generating ${numCount} ${finalRegion} Guest Bots for Guild [${finalClanId}] (Target-Until-Done + Anti-Rate-Limit)...`, "info", "system");

  // If app.py is already running, call its native api_create_team
  if (botProcess && botMode === "app" && !botProcess.killed) {
    try {
      const resp = await fetch("http://127.0.0.1:25567/api/create_team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: finalRegion,
          clan_id: finalClanId,
          count: numCount,
          password: finalPassword,
        }),
      });
      const data = await resp.json();
      broadcastAccountsUpdated();
      return res.json({ ...data, auto_password: true, region: finalRegion, clan_id: finalClanId, count: numCount });
    } catch (err: any) {
      addLog(`Failed to communicate with running bot: ${err.message}`, "warning", "system");
    }
  }

  isGuestGenerating = true;
  genProgressMsg = `টার্গেট: ${numCount}টি ${finalRegion} গেস্ট বট তৈরি শুরু হয়েছে (সবগুলো পূর্ণ না হওয়া পর্যন্ত চলবে)...`;

  // If bot is not running or on main.py, spawn a python worker to register accounts
  try {
    const pythonCode = `
import asyncio, json, sys, os
sys.path.insert(0, "${BOT_DIR}")
import app

async def run_gen():
    await app.create_four_accounts("${finalRegion}", "${finalClanId}", ${numCount}, "${finalPassword}", start_workers=False)

asyncio.run(run_gen())
`;
    const genProcess = spawn("python3", ["-c", pythonCode], {
      cwd: BOT_DIR,
      env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONPATH: BOT_DIR },
    });

    const syncPersistentBackup = () => {
      try {
        if (fs.existsSync(ACCOUNTS_FILE)) {
          const accs = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
          fs.writeFileSync(PERSISTENT_BACKUP, JSON.stringify(accs, null, 2), "utf-8");
          broadcastAccountsUpdated();
          return accs;
        }
      } catch {}
      return null;
    };

    genProcess.stdout?.on("data", (d) => {
      const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
      for (const line of lines) {
        genProgressMsg = line;
        const level = line.includes("✅") || line.includes("📦")
          ? "success"
          : line.includes("❌")
          ? "error"
          : line.includes("⏳") || line.includes("⚠️")
          ? "warning"
          : "info";
        addLog(line, level, "system");
        if (line.includes("saved:")) {
          syncPersistentBackup();
        }
      }
    });

    genProcess.stderr?.on("data", (d) => {
      const lines = d.toString().split("\n").filter((l: string) => l.trim().length > 0);
      for (const line of lines) {
        addLog(line, "warning", "system");
      }
    });

    genProcess.on("close", (code) => {
      isGuestGenerating = false;
      const accs = syncPersistentBackup();
      if (Array.isArray(accs)) {
        addLog(`✅ 1-Click Gen Completed: ${accs.length} total accounts saved and backed up.`, "success", "system");
      }
      broadcastAccountsUpdated();
      addLog(`Guest Account Generation finished (exit code ${code})`, code === 0 ? "success" : "warning", "system");
    });

    res.json({
      ok: true,
      msg: `টার্গেট ${numCount}টি ${finalRegion} গেস্ট বট তৈরি শুরু হয়েছে! রেট-লিমিট এড়াতে একটু সময় নিলেও সবগুলো তৈরি হয়ে সেভ হবে।`,
      region: finalRegion,
      clan_id: finalClanId,
      count: numCount,
      auto_password: true
    });
  } catch (err: any) {
    isGuestGenerating = false;
    res.status(500).json({ error: err.message });
  }
});

// Cache and Devices Management
app.get("/api/token_cache", (req, res) => {
  try {
    if (!fs.existsSync(TOKEN_CACHE_FILE)) return res.json({ cache: {} });
    const data = JSON.parse(fs.readFileSync(TOKEN_CACHE_FILE, "utf-8"));
    res.json({ cache: data, count: Object.keys(data).length });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/token_cache/clear", (req, res) => {
  try {
    fs.writeFileSync(TOKEN_CACHE_FILE, "{}", "utf-8");
    addLog("token_cache.json cleared", "warning", "system");
    res.json({ success: true, message: "Token cache cleared" });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/devices", (req, res) => {
  try {
    if (!fs.existsSync(DEVICES_FILE)) return res.json({ devices: {} });
    const data = JSON.parse(fs.readFileSync(DEVICES_FILE, "utf-8"));
    res.json({ devices: data, count: Object.keys(data).length });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/devices/clear", (req, res) => {
  try {
    fs.writeFileSync(DEVICES_FILE, "{}", "utf-8");
    addLog("devices.json reset", "warning", "system");
    res.json({ success: true, message: "Device profiles reset" });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Download full project zip (bot_engine only for VPS / Termux)
app.get("/api/download_project", async (req, res) => {
  try {
    const zipPath = path.join(__dirname, "FF_GUILD_BOT_UPDATED.zip");
    // Use python zipfile to bundle the bot_engine directory
    const pythonZip = `
import zipfile, os
zip_path = "${zipPath}"
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
    for root, dirs, files in os.walk("${BOT_DIR}"):
        if '__pycache__' in root:
            continue
        for file in files:
            full_path = os.path.join(root, file)
            arcname = os.path.relpath(full_path, "${BOT_DIR}")
            zipf.write(full_path, arcname)
print("ZIP_CREATED")
`;
    const p = spawn("python3", ["-c", pythonZip], { cwd: BOT_DIR });
    p.on("close", (code) => {
      if (code === 0 && fs.existsSync(zipPath)) {
        res.download(zipPath, "FF_GUILD_BOT_SUITE.zip", (err) => {
          try {
            fs.unlinkSync(zipPath);
          } catch {}
        });
      } else {
        res.status(500).json({ error: "Failed to create zip" });
      }
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Download full Render/GitHub-ready repository zip (includes Dockerfile, render.yaml, src/, server.ts, bot_engine/)
app.get("/api/download_full_app", async (req, res) => {
  try {
    const zipPath = path.join(__dirname, "FF_GUILD_BOT_RENDER_READY.zip");
    const pythonZip = `
import zipfile, os
root_dir = ${JSON.stringify(__dirname)}
zip_path = ${JSON.stringify(zipPath)}
exclude_dirs = {"node_modules", "dist", ".git", ".playwright-cli", "ff_guild_bot", "__pycache__", ".aistudio"}
exclude_files = {".env", "FF_GUILD_BOT_UPDATED.zip", "FF_GUILD_BOT_RENDER_READY.zip"}
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
    for root, dirs, files in os.walk(root_dir):
        dirs[:] = [d for d in dirs if d not in exclude_dirs]
        for file in files:
            if file in exclude_files or file.endswith(".zip"):
                continue
            full_path = os.path.join(root, file)
            arcname = os.path.relpath(full_path, root_dir)
            zipf.write(full_path, arcname)
print("FULL_ZIP_CREATED")
`;
    const p = spawn("python3", ["-c", pythonZip], { cwd: __dirname });
    p.on("close", (code) => {
      if (code === 0 && fs.existsSync(zipPath)) {
        res.download(zipPath, "FF_GUILD_BOT_RENDER_READY.zip", () => {
          try {
            fs.unlinkSync(zipPath);
          } catch {}
        });
      } else {
        res.status(500).json({ error: "Failed to create full repo zip" });
      }
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Vite Integration
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[FF GUILD BOT SUITE] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
