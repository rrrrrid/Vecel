import React, { useState, useEffect, useRef } from "react";
import {
  getSquadAssignment,
  getActiveRunningCount,
  partitionIntoSquads,
  clampBotGenerationCount,
} from "./utils/squad";
import {
  DEFAULT_GUILD_WARS_CONFIG,
  evaluateGuildWarsSchedule,
  GamePlaylistMode,
  GuildWarsConfig,
  GuildWarsEvaluation,
  GuildWarsOverrideMode,
} from "./utils/guildWarsSchedule";
import {
  ClusterSafetyConfig,
  DEFAULT_CLUSTER_CONFIG,
  ProxyEntry,
} from "./utils/clusterConfig";
import {
  BrRankTierKey,
  resolveAccountTelemetry,
} from "./utils/rankScore";
import { buildApiUrl } from "./utils/api";
import { GuildWarsStatusCard } from "./components/GuildWarsStatusCard";
import { GuildWarsSchedulerPanel } from "./components/GuildWarsSchedulerPanel";
import { ClusterSafetyPanel } from "./components/ClusterSafetyPanel";
import { VpsGuideView } from "./components/VpsGuideView";
import { RankShieldIcon, GuildRosterPreview } from "./components/RankBadge";
import {
  Play,
  Square,
  RotateCcw,
  RefreshCw,
  Terminal,
  Users,
  Shield,
  Zap,
  Download,
  Plus,
  Trash2,
  Copy,
  Check,
  Activity,
  Flame,
  BookOpen,
  Smartphone,
  Server,
  AlertTriangle,
  CheckCircle2,
  Pause,
  Search,
  Eye,
  EyeOff,
  UserPlus,
  Compass,
  FileJson,
  Cpu,
  Layers,
  ArrowRight,
  TrendingUp,
  Save,
  ClipboardPaste,
  ShieldCheck,
  ChevronRight,
  LayoutGrid,
  X,
  ExternalLink,
  Bot,
  Sparkles,
  Radio,
  CheckCheck,
  Clock,
  ArrowUpRight,
  Network,
  Award,
  Trophy,
} from "lucide-react";

interface Account {
  uid?: string;
  account_id?: string;
  auth_uid?: string;
  name?: string;
  nickname?: string;
  password?: string;
  token?: string;
  region?: string;
  level?: number;
  exp?: number;
  gained_exp?: number;
  matches?: number;
  rank_score?: number;
  br_rank_id?: number;
  rank_tier?: string;
  rank_tier_key?: BrRankTierKey;
  last_sync_at?: string;
  status?: string;
  is_paused?: boolean;
  created_at?: string;
  clan_id?: string;
}

interface LiveBotBot {
  uid: string;
  name: string;
  role: string;
  status: string;
  stepNumber: number;
  stepName: string;
  region: string;
  level?: number;
  exp?: number;
  gained_exp?: number;
  matches?: number;
  rank_score?: number;
  br_rank_id?: number;
  rank_tier?: string;
  rank_tier_key?: BrRankTierKey;
  lastAction: string;
}

function getRankBadgeClasses(tierKey: BrRankTierKey): string {
  switch (tierKey) {
    case "grandmaster":
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    case "master":
      return "bg-purple-500/20 text-purple-300 border-purple-500/40";
    case "heroic":
      return "bg-red-500/20 text-red-300 border-red-500/40";
    case "diamond":
      return "bg-cyan-500/20 text-cyan-300 border-cyan-500/40";
    case "platinum":
      return "bg-teal-500/20 text-teal-300 border-teal-500/40";
    case "gold":
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    case "silver":
      return "bg-slate-400/20 text-slate-200 border-slate-400/40";
    case "bronze":
      return "bg-orange-500/20 text-orange-300 border-orange-500/40";
    default:
      return "bg-slate-800/90 text-slate-400 border-slate-700";
  }
}

interface LiveTrackerData {
  isRunning: boolean;
  mode: "app" | "main" | "idle";
  runningCount: number;
  totalAccounts: number;
  activeBots: LiveBotBot[];
  currentStep: {
    stepNumber: number;
    title: string;
    detail: string;
    status: "idle" | "running" | "completed" | "warning";
  };
  guidance: {
    statusType: "info" | "success" | "warning" | "alert";
    title: string;
    message: string;
    checklist: string[];
  };
  isGenerating: boolean;
  generatingTargetCount?: number;
  guildWarsSchedule?: GuildWarsEvaluation;
  clusterSummary?: {
    profile: string;
    enabledProxies: number;
    totalProxies: number;
    proxyRotationMode: string;
    autoReplaceBanned: boolean;
  };
  lastUpdated: number;
}

interface BotStatus {
  isRunning: boolean;
  mode: "app" | "main" | "idle";
  pid: number | null;
  uptime: number;
  port: number;
  guildRunning?: boolean;
}

interface BotStats {
  total_accounts: number;
  active_accounts: number;
  total_matches: number;
  total_matches_started: number;
  total_active_matches: number;
  total_gained_exp: number;
  uptime: number;
  exp_per_hour: number;
  matches_per_hour: number;
  accounts: Account[];
  bot_running: boolean;
  creating: boolean;
  create_progress: string[];
  team_size: number;
  team_code?: string;
  leader_uid?: string;
  quarantine?: {
    quarantined_count: number;
  };
}

interface LogEntry {
  id: number;
  time: string;
  level: "info" | "success" | "warning" | "error";
  message: string;
  source: "bot" | "guild" | "system";
}

interface ConfirmDeleteTarget {
  uid?: string;
  token?: string;
  name?: string;
  index: number;
}

const REGIONS = [
  { code: "BD", name: "Bangladesh (বাংলাদেশ - ডিফল্ট)" },
  { code: "IND", name: "India / South Asia (ভারত)" },
  { code: "PK", name: "Pakistan (পাকিস্তান)" },
  { code: "ID", name: "Indonesia (ইন্দোনেশিয়া)" },
  { code: "SG", name: "Singapore / Malaysia (সিঙ্গাপুর)" },
  { code: "BR", name: "Brazil (ব্রাজিল)" },
  { code: "ME", name: "Middle East (মিডল ইস্ট)" },
  { code: "VN", name: "Vietnam (ভিয়েতনাম)" },
  { code: "TH", name: "Thailand (থাইল্যান্ড)" },
  { code: "RU", name: "Russia / CIS" },
  { code: "NA", name: "North America" },
];

export default function App() {
  // Navigation: "hub" is the clean organized home view, or a specific feature view
  const [activeTab, setActiveTab] = useState<
    "hub" | "ranked" | "accounts" | "generator" | "guild" | "cluster" | "terminal" | "guide"
  >("hub");

  // Persistent User Config (Real Guild Code & Region)
  const [savedGuildId, setSavedGuildId] = useState<string>(() => {
    return localStorage.getItem("ff_saved_guild_id") || "";
  });
  const [guildInput, setGuildInput] = useState<string>(() => {
    return localStorage.getItem("ff_saved_guild_id") || "";
  });
  const [selectedServerRegion, setSelectedServerRegion] = useState<string>("BD");
  const [showGuildModal, setShowGuildModal] = useState(false);

  // Bot State
  const [status, setStatus] = useState<BotStatus>({
    isRunning: false,
    mode: "idle",
    pid: null,
    uptime: 0,
    port: 25567,
  });

  const [stats, setStats] = useState<BotStats>({
    total_accounts: 0,
    active_accounts: 0,
    total_matches: 0,
    total_matches_started: 0,
    total_active_matches: 0,
    total_gained_exp: 0,
    uptime: 0,
    exp_per_hour: 0,
    matches_per_hour: 0,
    accounts: [],
    bot_running: false,
    creating: false,
    create_progress: [],
    team_size: 0,
  });

  const [rawAccounts, setRawAccounts] = useState<any[]>([]);
  const [liveTracker, setLiveTracker] = useState<LiveTrackerData | null>(null);
  const [lastAutoSyncTime, setLastAutoSyncTime] = useState<string>("এখনই");
  const [isAutoSyncing, setIsAutoSyncing] = useState<boolean>(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logFilter, setLogFilter] = useState<"all" | "bot" | "guild" | "error">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [syncProfilesLoading, setSyncProfilesLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hubRosterView, setHubRosterView] = useState<"cards" | "guild">("cards");

  // Forms - Defaulting to BD (Bangladesh)
  const [genRegion, setGenRegion] = useState("BD");
  const [genClanId, setGenClanId] = useState(() => savedGuildId || "");
  const [genCount, setGenCount] = useState(4);
  const [genPassword, setGenPassword] = useState("FFFZ");

  const [guildTargetId, setGuildTargetId] = useState(() => savedGuildId || "");
  const [guildApiOverride, setGuildApiOverride] = useState("");
  const [guildJoinLoading, setGuildJoinLoading] = useState(false);

  // Weekly Guild Wars Auto-Schedule Config State
  const [gwConfig, setGwConfig] = useState<GuildWarsConfig>(DEFAULT_GUILD_WARS_CONFIG);
  const [gwLiveSchedule, setGwLiveSchedule] = useState<GuildWarsEvaluation>(() =>
    evaluateGuildWarsSchedule(DEFAULT_GUILD_WARS_CONFIG)
  );
  const [gwSaving, setGwSaving] = useState(false);

  // Cluster Safety & Proxy Pool State
  const [clusterConfig, setClusterConfig] = useState<ClusterSafetyConfig>(DEFAULT_CLUSTER_CONFIG);
  const [proxies, setProxies] = useState<ProxyEntry[]>([]);
  const [clusterSaving, setClusterSaving] = useState(false);

  // Account Add Single Modal - Defaulting to BD
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<"guest" | "token">("guest");
  const [newUid, setNewUid] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newToken, setNewToken] = useState("");
  const [newName, setNewName] = useState("");
  const [newRegion, setNewRegion] = useState("BD");

  // Bulk Paste Real Accounts Modal - Defaulting to BD
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkRegion, setBulkRegion] = useState("BD");

  // Delete In-App Confirmation Modal (NO window.confirm!)
  const [deleteTarget, setDeleteTarget] = useState<ConfirmDeleteTarget | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState(false);

  // Show Credentials Modal
  const [viewCredsAccount, setViewCredsAccount] = useState<any | null>(null);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});

  // Raw JSON edit modal
  const [showJsonEditor, setShowJsonEditor] = useState(false);
  const [rawJsonText, setRawJsonText] = useState("");

  const terminalEndRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Fetch bot status, stats, config, accounts, and live tracker
  const fetchConfig = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/config"));
      if (res.ok) {
        const data = await res.json();
        if (data.guild_id) {
          setSavedGuildId(data.guild_id);
          setGuildInput(data.guild_id);
          setGenClanId(data.guild_id);
          setGuildTargetId(data.guild_id);
          localStorage.setItem("ff_saved_guild_id", data.guild_id);
        }
        if (data.region) {
          setSelectedServerRegion(data.region);
          setGenRegion(data.region);
        }
        if (data.guild_wars) {
          setGwConfig(data.guild_wars);
        }
        if (data.schedule) {
          setGwLiveSchedule(data.schedule);
        }
        if (data.cluster) {
          setClusterConfig(data.cluster);
        }
        if (Array.isArray(data.proxies)) {
          setProxies(data.proxies);
        }
      }
    } catch {}
  };

  const saveClusterConfig = async (
    nextCluster: ClusterSafetyConfig,
    nextProxies: ProxyEntry[]
  ) => {
    setClusterSaving(true);
    try {
      const res = await fetch(buildApiUrl("/api/config"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cluster: nextCluster, proxies: nextProxies }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.config?.cluster) setClusterConfig(data.config.cluster);
        else setClusterConfig(nextCluster);
        if (Array.isArray(data.config?.proxies)) setProxies(data.config.proxies);
        else setProxies(nextProxies);
        showToast("ক্লাস্টার সেফটি ও প্রক্সি সেটিংস সেভ হয়েছে!");
        fetchLiveTracker();
      } else {
        showToast(`সেভ ব্যর্থ: ${data.error || "Invalid proxy/config"}`);
      }
    } catch (e: any) {
      showToast(`সেভ ত্রুটি: ${e.message}`);
    } finally {
      setClusterSaving(false);
    }
  };

  const handleResetQuarantine = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/quarantine/reset"), { method: "POST" });
      if (res.ok) {
        showToast("কোয়ারেন্টাইন ওয়াচডগ রিসেট করা হয়েছে!");
        fetchStats();
      } else {
        showToast("কোয়ারেন্টাইন রিসেট করা যায়নি");
      }
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    }
  };

  const saveGuildWarsConfig = async (
    nextCfg: GuildWarsConfig,
    successToast?: string
  ) => {
    setGwSaving(true);
    try {
      const res = await fetch(buildApiUrl("/api/config"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guild_wars: nextCfg }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.config?.guild_wars) {
          setGwConfig(data.config.guild_wars);
        } else {
          setGwConfig(nextCfg);
        }
        if (data.schedule) {
          setGwLiveSchedule(data.schedule);
        } else {
          setGwLiveSchedule(evaluateGuildWarsSchedule(nextCfg));
        }
        showToast(
          successToast ||
            "সাপ্তাহিক Guild Wars শিডিউল সফলভাবে সেভ হয়েছে!"
        );
        fetchLiveTracker();
      } else {
        showToast(`শিডিউল সেভ ব্যর্থ: ${data.error || "Unknown error"}`);
      }
    } catch (e: any) {
      showToast(`শিডিউল সেভ ত্রুটি: ${e.message}`);
    } finally {
      setGwSaving(false);
    }
  };

  const handleQuickGuildWarsOverride = async (
    overrideMode: GuildWarsOverrideMode
  ) => {
    const nextCfg: GuildWarsConfig = { ...gwConfig, overrideMode };
    setGwConfig(nextCfg);
    const label =
      overrideMode === "guild_wars"
        ? "Guild Wars মোড সক্রিয় করা হয়েছে!"
        : overrideMode === "normal"
        ? "Normal Battle Royale মোড সক্রিয় করা হয়েছে!"
        : "অটো সাপ্তাহিক শিডিউল (বুধ/শুক্র/শনি) চালু হয়েছে!";
    await saveGuildWarsConfig(nextCfg, label);
  };

  const handleQuickPlaylistChange = async (
    gamePlaylist: GamePlaylistMode
  ) => {
    const nextCfg: GuildWarsConfig = { ...gwConfig, gamePlaylist };
    setGwConfig(nextCfg);
    const label =
      gamePlaylist === "clash_squad"
        ? "Clash Squad (Mode 15) — সব বট শুধু CS খেলবে!"
        : gamePlaylist === "lone_wolf"
        ? "Lone Wolf (Mode 43) — সব বট শুধু LW খেলবে!"
        : gamePlaylist === "br_normal"
        ? "BR Classic — সব বট শুধু Normal BR খেলবে!"
        : gamePlaylist === "br_ranked"
        ? "BR Ranked / Guild Wars মোড চালু হয়েছে!"
        : gamePlaylist === "auto_glory"
        ? "Auto Mix (Lv 1-2 CS → Lv 3+ LW) চালু হয়েছে!"
        : "BR Squad / Guild Wars মোড সক্রিয় হয়েছে!";
    await saveGuildWarsConfig(nextCfg, label);
  };

  const fetchStatus = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/bot/status"));
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {}
  };

  const fetchStats = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/bot/stats"));
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch {}
  };

  const fetchAccounts = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/accounts"));
      if (res.ok) {
        const data = await res.json();
        const accs = data.accounts || [];
        setRawAccounts(accs);
        if (accs.length > 0) {
          localStorage.setItem("ff_local_accounts_backup", JSON.stringify(accs));
        }
      }
    } catch {}
  };

  const fetchLiveTracker = async () => {
    try {
      setIsAutoSyncing(true);
      const res = await fetch(buildApiUrl("/api/bot/live_tracker"));
      if (res.ok) {
        const data: LiveTrackerData = await res.json();
        setLiveTracker(data);
        if (data.guildWarsSchedule) {
          setGwLiveSchedule(data.guildWarsSchedule);
        }
        const now = new Date();
        setLastAutoSyncTime(
          now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
        );
      }
    } catch {} finally {
      setTimeout(() => setIsAutoSyncing(false), 300);
    }
  };

  const handleSyncProfiles = async () => {
    if (rawAccounts.length === 0) {
      showToast("কোনো অ্যাকাউন্ট নেই। আগে অ্যাকাউন্ট যোগ করুন!");
      return;
    }
    setSyncProfilesLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/accounts/sync_profiles"), { method: "POST" });
      const data = await res.json();
      if (res.ok && data.success) {
        await Promise.all([fetchAccounts(), fetchStats(), fetchLiveTracker()]);
        const count = Number(data.refreshed ?? 0);
        if (count > 0) {
          showToast(`${count} টি বটের লেভেল, র‍্যাঙ্ক স্কোর ও গ্লোরি সিঙ্ক হয়েছে!`);
        } else {
          showToast("গ্যারেনা সার্ভার থেকে নতুন ডাটা আসেনি (প্রক্সি যোগ করুন অথবা বট চালু রাখুন)।");
        }
      } else {
        showToast(`সিঙ্ক ব্যর্থ: ${data.error || "Sync failed"}`);
      }
    } catch (e: any) {
      showToast(`সিঙ্ক ত্রুটি: ${e.message}`);
    } finally {
      setSyncProfilesLoading(false);
    }
  };

  // Fast burst polling for rapid UI sync during bot generation or actions
  const triggerAutoSyncBurst = () => {
    let count = 0;
    fetchAccounts();
    fetchLiveTracker();
    fetchStats();
    const burstTimer = setInterval(() => {
      count++;
      fetchAccounts();
      fetchLiveTracker();
      fetchStats();
      fetchStatus();
      if (count >= 10) clearInterval(burstTimer);
    }, 1200);
  };

  // 100% Automatic continuous background refresh (Runs every 2 seconds without requiring manual page reload)
  useEffect(() => {
    fetchConfig();
    fetchStatus();
    fetchStats();
    fetchAccounts();
    fetchLiveTracker();

    const interval = setInterval(() => {
      fetchStatus();
      fetchStats();
      fetchAccounts();
      fetchLiveTracker();
    }, 2000);

    return () => clearInterval(interval);
  }, []);

  // SSE Logs & Live Events Listener
  useEffect(() => {
    const eventSource = new EventSource(buildApiUrl("/api/logs/stream"));

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "history" && Array.isArray(data.logs)) {
          setLogs(data.logs);
        } else if (data.type === "accounts_updated") {
          // Instant automatic synchronization when accounts file changes on backend
          fetchAccounts();
          fetchStats();
          fetchLiveTracker();
        } else if (data.id && data.message) {
          const msg = data.message;
          setLogs((prev) => {
            const next = [...prev, data];
            if (next.length > 500) next.shift();
            return next;
          });

          // If a bot/account lifecycle message arrives, immediately sync without manual reload
          if (
            msg.includes("1-Click Gen Completed") ||
            msg.includes("Guest Account Generation finished") ||
            msg.includes("saved") ||
            msg.includes("deleted") ||
            msg.includes("joined successfully") ||
            msg.includes("ACCOUNTS_UPDATED")
          ) {
            fetchAccounts();
            fetchStats();
            fetchLiveTracker();
          }
        }
      } catch {}
    };

    return () => {
      eventSource.close();
    };
  }, []);

  // Auto-scroll terminal
  useEffect(() => {
    if (autoScroll && activeTab === "terminal" && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, autoScroll, activeTab]);

  // Save Guild ID Permanently
  const handleSaveGuildId = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanId = guildInput.trim();
    if (!cleanId) {
      showToast("দয়া করে সঠিক গিল্ড কোড লিখুন");
      return;
    }
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/config"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guild_id: cleanId, region: selectedServerRegion }),
      });
      if (res.ok) {
        setSavedGuildId(cleanId);
        setGenClanId(cleanId);
        setGuildTargetId(cleanId);
        localStorage.setItem("ff_saved_guild_id", cleanId);
        setShowGuildModal(false);
        showToast(`গিল্ড কোড [${cleanId}] সফলভাবে সেভ হয়েছে!`);
        fetchAccounts();
      } else {
        showToast("গিল্ড কোড সেভ করতে সমস্যা হয়েছে");
      }
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // IN-APP DELETE ACCOUNT (Fixed: 100% working without native confirm)
  const executeDeleteAccount = async () => {
    if (!deleteTarget) return;
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/accounts/delete"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: deleteTarget.uid,
          token: deleteTarget.token,
          index: deleteTarget.index,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`অ্যাকাউন্ট ${deleteTarget.uid || deleteTarget.name} সফলভাবে ডিলিট করা হয়েছে!`);
        setDeleteTarget(null);
        fetchAccounts();
        fetchStats();
      } else {
        showToast(`ডিলিট ব্যর্থ: ${data.error || "Unknown error"}`);
      }
    } catch (e: any) {
      showToast(`ডিলিট ব্যর্থ হয়েছে: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // IN-APP CLEAR ALL ACCOUNTS (Fixed: 100% working without native confirm)
  const executeClearAllAccounts = async () => {
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/accounts/clear_all"), { method: "POST" });
      if (res.ok) {
        setRawAccounts([]);
        localStorage.removeItem("ff_local_accounts_backup");
        setShowClearAllModal(false);
        showToast("সকল অ্যাকাউন্ট সফলভাবে মুছে ফেলা হয়েছে!");
        fetchAccounts();
        fetchStats();
      } else {
        showToast("অ্যাকাউন্ট মুছতে সমস্যা হয়েছে");
      }
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // Bulk Import Real Accounts
  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkText.trim()) {
      showToast("দয়া করে অ্যাকাউন্টের তথ্য পেস্ট করুন");
      return;
    }
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/accounts/bulk_import"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: bulkText,
          default_region: bulkRegion,
          default_clan_id: savedGuildId || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`${data.imported} টি রিয়েল অ্যাকাউন্ট সফলভাবে সেভ হয়েছে!`);
        setShowBulkModal(false);
        setBulkText("");
        fetchAccounts();
        fetchStats();
      } else {
        showToast(`Error: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Import failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // Bot Actions
  const handleStartBot = async (mode: "app" | "main") => {
    if (rawAccounts.length === 0) {
      showToast("বট চালু করার আগে রিয়েল অ্যাকাউন্ট যোগ করুন!");
      setShowBulkModal(true);
      return;
    }
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/bot/start"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`স্কোয়াড বট চালু হয়েছে (${mode === "main" ? "main.py" : "app.py"})`);
        setActiveTab("terminal");
      } else {
        showToast(`Error: ${data.error}`);
      }
      fetchStatus();
      fetchStats();
    } catch (e: any) {
      showToast(`Failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleStopBot = async () => {
    setIsActionLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/bot/stop"), { method: "POST" });
      const data = await res.json();
      showToast(data.message || "বট বন্ধ করা হয়েছে");
      fetchStatus();
      fetchStats();
    } catch (e: any) {
      showToast(`Failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRestartBot = async () => {
    setIsActionLoading(true);
    try {
      await fetch(buildApiUrl("/api/bot/restart"), { method: "POST" });
      showToast("বট রিস্টার্ট হচ্ছে...");
      setTimeout(() => {
        fetchStatus();
        fetchStats();
      }, 2000);
    } catch (e: any) {
      showToast(`Failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // 1-Click Auto Guest Generator (No Password Needed)
  const triggerOneClickGenerate = async (count = 4) => {
    const clanId = (savedGuildId || genClanId || "3105331459").trim();
    setIsActionLoading(true);
    triggerAutoSyncBurst();
    try {
      const res = await fetch(buildApiUrl("/api/accounts/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: "BD",
          clan_id: clanId,
          count: count,
        }),
      });
      const data = await res.json();
      showToast(data.msg || "১-ক্লিকে ৪টি BD গেস্ট বট তৈরি শুরু হয়েছে! স্বয়ংক্রিয়ভাবে ডিসপ্লেতে যুক্ত হবে।");
      triggerAutoSyncBurst();
    } catch (e: any) {
      showToast(`Generation failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // Generator Action
  const handleGenerateGuests = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clanId = (genClanId || savedGuildId || "3105331459").trim();
    const safeCount = clampBotGenerationCount(genCount);
    setGenCount(safeCount);
    setIsActionLoading(true);
    triggerAutoSyncBurst();
    try {
      const res = await fetch(buildApiUrl("/api/accounts/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: genRegion || "BD",
          clan_id: clanId,
          count: safeCount,
        }),
      });
      const data = await res.json();
      showToast(data.msg || `${safeCount}টি গেস্ট অ্যাকাউন্ট তৈরি শুরু হয়েছে! ডিসপ্লে স্বয়ংক্রিয়ভাবে আপডেট হচ্ছে।`);
      triggerAutoSyncBurst();
    } catch (e: any) {
      showToast(`Generation failed: ${e.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // Guild Join Action
  const handleGuildJoin = async (e?: React.FormEvent, testSingle: boolean = false) => {
    if (e) e.preventDefault();
    const gId = (guildTargetId || savedGuildId).trim();
    if (!gId) {
      showToast("দয়া করে গিল্ড কোড লিখুন");
      return;
    }
    if (rawAccounts.length === 0) {
      showToast("কোনো অ্যাকাউন্ট নেই। আগে অ্যাকাউন্ট যুক্ত করুন!");
      return;
    }
    setGuildJoinLoading(true);
    try {
      const res = await fetch(buildApiUrl("/api/guild/join"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guild_id: gId,
          api_base: guildApiOverride.trim() || undefined,
          test_single: testSingle,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast(testSingle ? "১টি বট দিয়ে গিল্ড টেস্ট জয়েন শুরু হয়েছে!" : `${data.accountsCount} টি অ্যাকাউন্ট দিয়ে গিল্ড জয়েন শুরু হয়েছে!`);
        setActiveTab("terminal");
      } else {
        showToast(`Error: ${data.error}`);
      }
    } catch (e: any) {
      showToast(`Guild join failed: ${e.message}`);
    } finally {
      setGuildJoinLoading(false);
    }
  };

  // Add Account Action
  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        name: newName,
        region: newRegion,
        clan_id: savedGuildId || undefined,
      };
      if (addMode === "token") {
        if (!newToken.trim()) {
          showToast("টোকেন আবশ্যক");
          return;
        }
        payload.token = newToken.trim();
      } else {
        if (!newUid.trim() || !newPassword.trim()) {
          showToast("UID এবং পাসওয়ার্ড দুটিই আবশ্যক");
          return;
        }
        payload.uid = newUid.trim();
        payload.password = newPassword.trim();
      }

      const res = await fetch(buildApiUrl("/api/accounts/add"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        showToast("অ্যাকাউন্ট সফলভাবে সেভ হয়েছে!");
        setShowAddModal(false);
        setNewUid("");
        setNewPassword("");
        setNewToken("");
        setNewName("");
        fetchAccounts();
        fetchStats();
      } else {
        const d = await res.json();
        showToast(`Error: ${d.error}`);
      }
    } catch (e: any) {
      showToast(`Failed: ${e.message}`);
    }
  };

  // Clear Token Cache
  const handleClearCache = async () => {
    try {
      const res = await fetch(buildApiUrl("/api/token_cache/clear"), { method: "POST" });
      if (res.ok) showToast("টোকেন ক্যাশ পরিষ্কার করা হয়েছে");
    } catch (e: any) {
      showToast(`Failed: ${e.message}`);
    }
  };

  // Clear Logs
  const handleClearLogs = async () => {
    try {
      await fetch(buildApiUrl("/api/logs/clear"), { method: "POST" });
      setLogs([]);
      showToast("টার্মিনাল লগ ক্লিয়ার করা হয়েছে");
    } catch {}
  };

  // Copy helper
  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`${label} কপি করা হয়েছে!`);
  };

  const formatUptime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const filteredLogs = logs.filter((l) => {
    if (logFilter === "bot" && l.source !== "bot") return false;
    if (logFilter === "guild" && l.source !== "guild") return false;
    if (logFilter === "error" && l.level !== "error") return false;
    if (searchTerm && !l.message.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#07090e] text-slate-100 flex flex-col selection:bg-amber-500 selection:text-black">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 border border-amber-500/50 text-amber-300 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-bounce">
          <Zap className="w-5 h-5 text-amber-400" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Main Top Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-2.5 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => setActiveTab("hub")}
            className="flex items-center gap-2.5 cursor-pointer text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-amber-600 via-orange-500 to-yellow-400 flex items-center justify-center font-black text-sm text-black">
              FF
            </div>
            <span className="font-bold text-sm tracking-wide text-slate-100 whitespace-nowrap">
              FF Glory Bot
            </span>
          </button>

          {/* Zone 2: Primary Nav Links */}
          <nav
            aria-label="প্রধান নেভিগেশন"
            className="hidden md:flex items-center gap-1 text-xs font-semibold"
          >
            {(
              [
                { id: "hub", label: "হাব" },
                { id: "ranked", label: "র‍্যাঙ্ক ও মোড" },
                { id: "accounts", label: `অ্যাকাউন্ট (${rawAccounts.length})` },
                { id: "guild", label: "গিল্ড" },
                { id: "terminal", label: "টার্মিনাল" },
                { id: "guide", label: "গাইড" },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === nav.id
                    ? "bg-amber-500/15 text-amber-300"
                    : "text-slate-300 hover:text-white hover:bg-slate-900"
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Master Engine Control */}
          <div className="flex items-center gap-2 shrink-0">
            {!status.isRunning ? (
              <button
                type="button"
                onClick={() => handleStartBot("main")}
                disabled={isActionLoading}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs rounded-xl transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Bot</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-emerald-400 text-xs font-mono tabular-nums whitespace-nowrap">
                  {formatUptime(status.uptime)}
                </span>
                <button
                  type="button"
                  onClick={handleStopBot}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl transition cursor-pointer whitespace-nowrap"
                >
                  Stop
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Compact Guild + Mobile Nav Sub-Bar */}
        <div className="bg-slate-900/90 border-t border-slate-800 px-4 py-1.5">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-slate-400">গিল্ড:</span>
              <span className="text-amber-300 font-mono font-bold">
                {savedGuildId || "সেট নেই"}
              </span>
              <button
                type="button"
                onClick={() => setShowGuildModal(true)}
                className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer ml-1"
              >
                {savedGuildId ? "পরিবর্তন" : "সেট করুন"}
              </button>
            </div>

            <div className="flex md:hidden items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: "hub", label: "হাব" },
                  { id: "ranked", label: "র‍্যাঙ্ক" },
                  { id: "accounts", label: "আইডি" },
                  { id: "terminal", label: "লগ" },
                  { id: "guide", label: "গাইড" },
                ] as const
              ).map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setActiveTab(nav.id)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                    activeTab === nav.id
                      ? "bg-amber-500 text-black"
                      : "text-slate-300"
                  }`}
                >
                  {nav.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-6xl mx-auto px-4 py-5 flex-1 w-full">
        {/* ========================================================= */}
        {/* VIEW 1: CLEAN DECLUTTERED HUB */}
        {/* ========================================================= */}
        {activeTab === "hub" && (
          <div className="space-y-4">
            {/* 1. Compact KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-900/90 border border-slate-800 px-4 py-3 rounded-2xl">
                <span className="text-[11px] text-slate-400 block">মোট গ্লোরি / EXP</span>
                <span className="text-xl font-black text-amber-400 font-mono tabular-nums mt-0.5 block">
                  +{stats.total_gained_exp.toLocaleString()}
                </span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 px-4 py-3 rounded-2xl">
                <span className="text-[11px] text-slate-400 block">অ্যাক্টিভ বট</span>
                <span className="text-xl font-black text-cyan-400 font-mono tabular-nums mt-0.5 block">
                  {rawAccounts.length} টি
                </span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 px-4 py-3 rounded-2xl">
                <span className="text-[11px] text-slate-400 block">ম্যাচ শেষ</span>
                <span className="text-xl font-black text-emerald-400 font-mono tabular-nums mt-0.5 block">
                  {stats.total_matches}
                </span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 px-4 py-3 rounded-2xl">
                <span className="text-[11px] text-slate-400 block">ইঞ্জিন</span>
                <span
                  className={`text-xl font-black font-mono mt-0.5 block ${
                    status.isRunning ? "text-emerald-400" : "text-slate-400"
                  }`}
                >
                  {status.isRunning ? "ONLINE" : "STANDBY"}
                </span>
              </div>
            </div>

            {/* 2. Quick 5-Mode Selector + Direct Ranked Link */}
            <GuildWarsStatusCard
              config={gwConfig}
              schedule={liveTracker?.guildWarsSchedule || gwLiveSchedule}
              isSaving={gwSaving}
              onQuickPlaylist={handleQuickPlaylistChange}
              onQuickOverride={handleQuickGuildWarsOverride}
              onOpenSettings={() => setActiveTab("ranked")}
            />

            {/* 3. Compact Quick Action Bar */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!status.isRunning ? (
                  <button
                    type="button"
                    onClick={() => handleStartBot("main")}
                    disabled={isActionLoading || rawAccounts.length === 0}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>বট চালু করুন</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopBot}
                    disabled={isActionLoading}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>বট থামান</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isActionLoading}
                  onClick={() => triggerOneClickGenerate(4)}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+৪টি BD বট</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowBulkModal(true)}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-emerald-400" />
                  <span>আইডি পেস্ট</span>
                </button>

                <button
                  type="button"
                  disabled={guildJoinLoading || rawAccounts.length === 0}
                  onClick={() => handleGuildJoin(undefined, false)}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>{guildJoinLoading ? "জয়েন হচ্ছে..." : "গিল্ডে জয়েন"}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSyncProfiles}
                  disabled={syncProfilesLoading || rawAccounts.length === 0}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold text-xs rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Award className={`w-3.5 h-3.5 ${syncProfilesLoading ? "animate-spin" : ""}`} />
                  <span>{syncProfilesLoading ? "সিঙ্ক হচ্ছে..." : "Lv ও Rank সিঙ্ক"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    fetchAccounts();
                    fetchLiveTracker();
                    fetchStats();
                    fetchStatus();
                    showToast("রিফ্রেশ হয়েছে");
                  }}
                  title="রিফ্রেশ"
                  aria-label="ডাটা রিফ্রেশ করুন"
                  className="p-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl cursor-pointer transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isAutoSyncing ? "animate-spin text-emerald-400" : ""}`} />
                </button>
              </div>
            </div>

            {/* 4. Active Bot Roster & Guild Member View */}
            {rawAccounts.length > 0 && (
              <section
                aria-label="সক্রিয় বট স্কোয়াড"
                className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-bold text-slate-200 flex items-center gap-2">
                    <Users className="w-4 h-4 text-cyan-400" />
                    <span>
                      সক্রিয় বট ({rawAccounts.length} টি · {partitionIntoSquads(rawAccounts).length} স্কোয়াড)
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      ({lastAutoSyncTime})
                    </span>
                  </h2>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label="বট ডিসপ্লে ফরম্যাট"
                      className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => setHubRosterView("cards")}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition whitespace-nowrap ${
                          hubRosterView === "cards"
                            ? "bg-amber-500 text-black"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        স্কোয়াড কার্ড
                      </button>
                      <button
                        type="button"
                        onClick={() => setHubRosterView("guild")}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition whitespace-nowrap ${
                          hubRosterView === "guild"
                            ? "bg-amber-500 text-black"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        গিল্ড লিস্ট ভিউ
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab("accounts")}
                      className="text-xs text-amber-400 hover:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>সব দেখুন</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {hubRosterView === "guild" ? (
                  <GuildRosterPreview
                    bots={rawAccounts.map((acc, index) =>
                      resolveAccountTelemetry(
                        acc,
                        index,
                        stats.accounts,
                        liveTracker?.activeBots || []
                      )
                    )}
                    guildId={savedGuildId || "3107462157"}
                    isRunning={status.isRunning}
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {rawAccounts.map((acc, index) => {
                      const uid = acc.uid || acc.account_id || `Bot_${index + 1}`;
                      const squadInfo = getSquadAssignment(index);
                      const telem = resolveAccountTelemetry(
                        acc,
                        index,
                        stats.accounts,
                        liveTracker?.activeBots || []
                      );
                      return (
                        <div
                          key={uid + "_" + index}
                          className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 hover:border-slate-700 transition flex flex-col justify-between space-y-2"
                        >
                          <div className="flex items-center justify-between gap-1.5 text-[11px]">
                            <span
                              className={`font-semibold ${
                                squadInfo.isLeader ? "text-amber-300" : "text-slate-400"
                              }`}
                            >
                              {squadInfo.shortRoleLabelBn}
                            </span>
                            <span className="font-mono font-bold text-cyan-300 tabular-nums">
                              Lv.{telem.level} · {telem.region || "BD"}
                            </span>
                          </div>

                          <div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {telem.nickname}
                            </div>
                            <div className="font-mono font-bold text-white text-xs truncate">
                              {uid}
                            </div>
                          </div>

                          <div className="bg-slate-900/90 border border-slate-800/80 rounded-lg p-2 space-y-1 text-[11px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="inline-flex items-center gap-1.5 min-w-0">
                                <RankShieldIcon tierKey={telem.rank_tier_key} size={18} />
                                <span
                                  className={`font-semibold truncate ${
                                    telem.rank_score > 0 ? "text-slate-100" : "text-slate-400"
                                  }`}
                                >
                                  {telem.rank_tier}
                                </span>
                              </span>
                              <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                                {telem.rank_score > 0
                                  ? `${telem.rank_score.toLocaleString()}`
                                  : "0 pts"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800/70 font-mono tabular-nums">
                              <span className="text-emerald-400 font-semibold">
                                +{telem.gained_exp.toLocaleString()} EXP
                              </span>
                              <span className="text-slate-300">{telem.matches} ম্যাচ</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 text-[11px]">
                            <span className="text-slate-400 truncate">
                              {status.isRunning ? "রানিং" : "প্রস্তুত"}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  uid: acc.uid,
                                  token: acc.token,
                                  name: acc.name,
                                  index,
                                })
                              }
                              className="text-rose-400 hover:text-rose-300 p-1 rounded hover:bg-rose-500/10 cursor-pointer transition"
                              aria-label={`Delete ${uid}`}
                              title="ডিলিট"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 5. Compact Feature Shortcuts Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                {
                  tab: "ranked" as const,
                  icon: Trophy,
                  title: "র‍্যাঙ্ক ও মোড",
                  meta: gwLiveSchedule.activeModeLabelBn,
                  color: "text-amber-400",
                },
                {
                  tab: "accounts" as const,
                  icon: Users,
                  title: "অ্যাকাউন্ট",
                  meta: `${rawAccounts.length} আইডি`,
                  color: "text-cyan-400",
                },
                {
                  tab: "generator" as const,
                  icon: UserPlus,
                  title: "বট জেনারেটর",
                  meta: "অটো তৈরি",
                  color: "text-emerald-400",
                },
                {
                  tab: "guild" as const,
                  icon: Shield,
                  title: "গিল্ড জয়েন",
                  meta: savedGuildId || "সেট করুন",
                  color: "text-purple-400",
                },
                {
                  tab: "terminal" as const,
                  icon: Terminal,
                  title: "টার্মিনাল",
                  meta: `${logs.length} লগ`,
                  color: "text-green-400",
                },
                {
                  tab: "cluster" as const,
                  icon: Network,
                  title: "ক্লাস্টার ও প্রক্সি",
                  meta: `${proxies.filter((p) => p.enabled).length} প্রক্সি`,
                  color: "text-indigo-400",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => setActiveTab(item.tab)}
                    className="bg-slate-900/90 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-700 rounded-xl p-3 text-left transition cursor-pointer flex items-center gap-2.5"
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {item.meta}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 1B: DEDICATED RANKED & MODE SETUP */}
        {/* ========================================================= */}
        {activeTab === "ranked" && (
          <div className="max-w-4xl mx-auto space-y-4">
            <button
              type="button"
              onClick={() => setActiveTab("hub")}
              className="text-xs text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>← হাব মেনুতে ফিরে যান</span>
            </button>

            <GuildWarsSchedulerPanel
              config={gwConfig}
              isSaving={gwSaving}
              eligibleRankedCount={
                rawAccounts.filter((acc, idx) => {
                  const t = resolveAccountTelemetry(
                    acc,
                    idx,
                    stats.accounts,
                    liveTracker?.activeBots || []
                  );
                  return t.level >= 2;
                }).length
              }
              totalBotCount={rawAccounts.length}
              onChange={setGwConfig}
              onSave={(cfg) => saveGuildWarsConfig(cfg)}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 2: MANAGE & DELETE ACCOUNTS (ডিলিট সিস্টেম ১০০% ঠিক) */}
        {/* ========================================================= */}
        {activeTab === "accounts" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-900 border border-slate-800 p-4 rounded-2xl">
              <div>
                <button
                  onClick={() => setActiveTab("hub")}
                  className="text-xs text-amber-400 hover:underline flex items-center gap-1 mb-1 cursor-pointer"
                >
                  <span>← ফিরে যান (Back to Menu)</span>
                </button>
                <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                  <span>অ্যাকাউন্ট লিস্ট ও ডিলিট অপশন</span>
                  <span className="px-2 py-0.5 text-xs rounded-full bg-slate-800 text-amber-400 font-mono">
                    {rawAccounts.length}
                  </span>
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {rawAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSyncProfiles}
                    disabled={syncProfilesLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-semibold rounded-xl transition cursor-pointer disabled:opacity-50"
                  >
                    <Award className={`w-3.5 h-3.5 ${syncProfilesLoading ? "animate-spin" : ""}`} />
                    <span>{syncProfilesLoading ? "সিঙ্ক হচ্ছে..." : "প্রোফাইল সিঙ্ক (Lv & Rank)"}</span>
                  </button>
                )}
                <button
                  onClick={() => setShowBulkModal(true)}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  + পেস্ট করুন
                </button>
                <button
                  onClick={() => setShowAddModal(true)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-xl transition cursor-pointer"
                >
                  + সিঙ্গেল যোগ
                </button>
                {rawAccounts.length > 0 && (
                  <button
                    onClick={() => setShowClearAllModal(true)}
                    className="px-3 py-1.5 bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/40 text-xs rounded-xl transition cursor-pointer"
                  >
                    সব ডিলিট করুন
                  </button>
                )}
              </div>
            </div>

            {/* Account Cards List */}
            {rawAccounts.length === 0 ? (
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
                  <Users className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-base text-slate-200">
                  কোনো অ্যাকাউন্ট সেভ নেই (Clean State)
                </h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  নতুন রিয়েল অ্যাকাউন্ট পেস্ট করুন অথবা গেস্ট জেনারেটর দিয়ে তৈরি করুন।
                </p>
                <button
                  onClick={() => setShowBulkModal(true)}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-xl cursor-pointer"
                >
                  Paste Real Accounts Now
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {rawAccounts.map((acc, idx) => {
                  const uid = acc.uid || (acc.token ? `tok_${acc.token.slice(0, 8)}` : `acc_${idx + 1}`);
                  const isRevealed = revealedPasswords[uid];
                  const telem = resolveAccountTelemetry(
                    acc,
                    idx,
                    stats.accounts,
                    liveTracker?.activeBots || []
                  );

                  return (
                    <div
                      key={idx}
                      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between hover:border-slate-700 transition space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold font-mono text-sm shrink-0">
                            #{idx + 1}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-sm text-slate-100">
                                {telem.nickname || acc.name || `Real_Account_${idx + 1}`}
                              </h4>
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono text-[10px] font-bold">
                                Lv. {telem.level}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400">
                              Region: {telem.region || acc.region || "BD"} • Guild: {acc.clan_id || savedGuildId || "Default"}
                            </span>
                          </div>
                        </div>

                        {/* DELETE BUTTON (Direct In-App Modal) */}
                        <button
                          onClick={() =>
                            setDeleteTarget({
                              uid: acc.uid,
                              token: acc.token,
                              name: acc.name || `Account #${idx + 1}`,
                              index: idx,
                            })
                          }
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900 text-rose-300 hover:text-rose-200 border border-rose-800/50 rounded-xl text-xs font-medium transition cursor-pointer shrink-0"
                          title="Delete this account"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>ডিলিট (Delete)</span>
                        </button>
                      </div>

                      {/* Level, BR Rank Score & Glory Telemetry Strip */}
                      <div className="grid grid-cols-3 gap-2 bg-slate-950/90 border border-slate-800/80 rounded-xl p-2.5 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 block">লেভেল ও EXP</span>
                          <span className="font-mono font-bold text-cyan-300 block">
                            Lv. {telem.level}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {telem.exp.toLocaleString()} EXP
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">BR র‍্যাঙ্ক স্কোর</span>
                          <span className="font-mono font-bold text-amber-300 block">
                            {telem.rank_score > 0 ? `${telem.rank_score.toLocaleString()} pts` : "0 pts"}
                          </span>
                          <span className="inline-flex items-center gap-1 mt-0.5">
                            <RankShieldIcon tierKey={telem.rank_tier_key} size={16} />
                            <span className={`inline-block px-1.5 py-0.2 rounded border text-[10px] font-bold ${getRankBadgeClasses(telem.rank_tier_key)}`}>
                              {telem.rank_tier}
                            </span>
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">গ্লোরি ও ম্যাচ</span>
                          <span className="font-mono font-bold text-emerald-400 block">
                            +{telem.gained_exp.toLocaleString()} EXP
                          </span>
                          <span className="font-mono text-[10px] text-slate-300">
                            {telem.matches} টি ম্যাচ
                          </span>
                        </div>
                      </div>

                      {/* Credentials display with copy & show password */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800/80 font-mono text-xs space-y-1">
                        {acc.uid && (
                          <div className="flex items-center justify-between text-slate-300">
                            <span className="text-slate-500">UID:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="select-all font-bold">{acc.uid}</span>
                              <button
                                onClick={() => copyToClipboard(acc.uid, "UID")}
                                className="text-amber-400 hover:text-amber-300 p-0.5"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}

                        {acc.password && (
                          <div className="flex items-center justify-between text-slate-300">
                            <span className="text-slate-500">Password:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] select-all max-w-[160px] truncate">
                                {isRevealed ? acc.password : "••••••••••••"}
                              </span>
                              <button
                                onClick={() =>
                                  setRevealedPasswords((prev) => ({
                                    ...prev,
                                    [uid]: !prev[uid],
                                  }))
                                }
                                className="text-slate-400 hover:text-slate-200"
                              >
                                {isRevealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              </button>
                              <button
                                onClick={() => copyToClipboard(acc.password, "Password")}
                                className="text-amber-400 hover:text-amber-300"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}

                        {acc.token && (
                          <div className="flex items-center justify-between text-slate-300">
                            <span className="text-slate-500">Token:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] truncate max-w-[150px]">
                                {acc.token.slice(0, 16)}...
                              </span>
                              <button
                                onClick={() => copyToClipboard(acc.token, "Token")}
                                className="text-amber-400 hover:text-amber-300"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 3: GUEST ACCOUNT GENERATOR */}
        {/* ========================================================= */}
        {activeTab === "generator" && (
          <div className="max-w-2xl mx-auto space-y-4">
            <button
              onClick={() => setActiveTab("hub")}
              className="text-xs text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>← ফিরে যান (Back to Menu)</span>
            </button>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
              <div className="flex items-center gap-3 border-b border-slate-800 pb-3.5 mb-4">
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-400">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-100">
                    Free Fire Guest Account Generator
                  </h3>
                  <p className="text-xs text-slate-400">
                    অটোমেটিকভাবে নতুন গেস্ট আইডি জেনারেট করে স্কোয়াডে সেভ করুন।
                  </p>
                </div>
              </div>

              <form onSubmit={handleGenerateGuests} className="space-y-4 text-xs">
                <div>
                  <label className="block font-medium text-slate-300 uppercase mb-1">
                    সার্ভার অঞ্চল (Server Region)
                  </label>
                  <select
                    value={genRegion}
                    onChange={(e) => setGenRegion(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-200"
                  >
                    {REGIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.code} - {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-300 uppercase mb-1">
                    টার্গেট গিল্ড আইডি (Guild ID) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 3105331459"
                    value={genClanId}
                    onChange={(e) => setGenClanId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                  />
                </div>

                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">অটোমেটিক গ্যারেনা পাসওয়ার্ড</span>
                    <span className="px-2 py-0.5 text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full font-bold">
                      পাসওয়ার্ড দেওয়া লাগবে না (100% Auto)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    আপনার কোনো পাসওয়ার্ড লিখতে হবে না। সিস্টেম স্বয়ংক্রিয়ভাবে গ্যারেনা সার্ভার থেকে আসল এনক্রিপ্টেড পাসওয়ার্ড তৈরি করে নতুন ফ্রেশ গেস্ট আইডি বানিয়ে দেবে।
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="gen-bot-count" className="block font-medium text-slate-300 uppercase">
                      কতটি বট তৈরি করবেন (১ – ৫০)
                    </label>
                    <span className="text-[11px] text-emerald-400 font-semibold">
                      Target-Until-Done + Auto Retry
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[4, 8, 10, 12, 16, 20].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGenCount(preset)}
                        className={`px-3 py-1.5 rounded-lg font-mono font-bold text-xs border transition cursor-pointer ${
                          genCount === preset
                            ? "bg-amber-500 text-black border-amber-400"
                            : "bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500"
                        }`}
                      >
                        {preset}টি
                      </button>
                    ))}
                  </div>

                  <input
                    id="gen-bot-count"
                    type="number"
                    min={1}
                    max={50}
                    value={genCount}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setGenCount(Number.isFinite(val) ? Math.max(1, Math.min(50, val)) : 1);
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                    placeholder="যেকোনো সংখ্যা লিখুন (যেমন: 8 বা 10)"
                  />

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    রেট-লিমিট এড়াতে প্রয়োজনে সাময়িক বিরতি ও অটো-রিট্রাই নিয়ে আপনার দেওয়া ঠিক <strong className="text-amber-300">{genCount}টি বটই</strong> তৈরি করে সেভ করা হবে।
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400">
                    সার্ভার: <strong className="text-amber-400">{genRegion}</strong> | গিল্ড: <strong className="text-amber-400">{genClanId || savedGuildId || "3105331459"}</strong>
                  </span>
                  <button
                    type="submit"
                    disabled={isActionLoading}
                    className="px-6 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs rounded-xl shadow-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Zap className="w-4 h-4 fill-current" />
                    <span>{isActionLoading ? "বট জেনারেট হচ্ছে..." : `${genCount}টি বট তৈরি করুন`}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 4: GUILD GLORY JOINER */}
        {/* ========================================================= */}
        {activeTab === "guild" && (
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setActiveTab("hub")}
                className="text-xs text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>← হাব মেনুতে ফিরে যান</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("ranked")}
                className="text-xs text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>র‍্যাঙ্ক ও মোড সেটআপ →</span>
              </button>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-purple-500/10 border border-purple-500/30 rounded-xl text-purple-400">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-bold text-base text-slate-100">
                      গিল্ড জয়েন কন্ট্রোল
                    </h2>
                    <p className="text-xs text-slate-400">
                      গিল্ড স্লট খালি ও Auto-Approve থাকলে সব বট একসাথে জয়েন করবে
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={(e) => handleGuildJoin(e, false)} className="space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Guild ID *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="যেমন: 3107462157"
                    value={guildTargetId}
                    onChange={(e) => setGuildTargetId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 font-mono"
                  />
                </div>

                <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-slate-400">
                    রেডি বট: <strong className="text-amber-400 font-mono">{rawAccounts.length}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={guildJoinLoading || rawAccounts.length === 0}
                      onClick={() => handleGuildJoin(undefined, true)}
                      className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl border border-slate-700 transition cursor-pointer disabled:opacity-50"
                    >
                      ১টি বট টেস্ট
                    </button>
                    <button
                      type="submit"
                      disabled={guildJoinLoading || rawAccounts.length === 0}
                      className="px-5 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      {guildJoinLoading ? "জয়েন হচ্ছে..." : "সব বট গিল্ডে পাঠান"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 5: TERMUX LIVE TERMINAL */}
        {/* ========================================================= */}
        {activeTab === "terminal" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <button
                onClick={() => setActiveTab("hub")}
                className="text-xs text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>← ফিরে যান (Back to Menu)</span>
              </button>
              <div className="flex gap-2">
                <button
                  onClick={handleClearLogs}
                  className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg cursor-pointer"
                >
                  Clear Console
                </button>
                <button
                  onClick={() => setAutoScroll(!autoScroll)}
                  className={`px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                    autoScroll ? "bg-amber-500/10 text-amber-400 border-amber-500/30" : "bg-slate-800 text-slate-400 border-slate-700"
                  }`}
                >
                  Auto-Scroll: {autoScroll ? "ON" : "OFF"}
                </button>
              </div>
            </div>

            <div className="bg-[#040608] border border-slate-800 rounded-2xl p-4 font-mono text-xs h-[480px] overflow-y-auto space-y-1 terminal-glow">
              {logs.length === 0 ? (
                <div className="text-slate-600 py-12 text-center font-sans">
                  কন্সোল প্রস্তুত। বট চালু করলে বা কোনো অ্যাকশন নিলে এখানে লাইভ আউটপুট দেখতে পাবেন।
                </div>
              ) : (
                logs.map((log) => {
                  let color = "text-slate-300";
                  if (log.level === "error") color = "text-rose-400";
                  else if (log.level === "warning") color = "text-amber-400";
                  else if (log.level === "success") color = "text-emerald-400";

                  return (
                    <div key={log.id} className="flex items-start gap-2 py-0.5 px-1 hover:bg-slate-900/40">
                      <span className="text-slate-600 text-[11px] shrink-0">[{log.time}]</span>
                      <span className={`break-all leading-relaxed ${color}`}>{log.message}</span>
                    </div>
                  );
                })
              )}
              <div ref={terminalEndRef} />
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 6: CLUSTER SAFETY & PROXY ENGINE */}
        {/* ========================================================= */}
        {activeTab === "cluster" && (
          <div className="max-w-4xl mx-auto space-y-4">
            <button
              onClick={() => setActiveTab("hub")}
              className="text-xs text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>← ফিরে যান (Back to Menu)</span>
            </button>

            <ClusterSafetyPanel
              config={clusterConfig}
              proxies={proxies}
              botCount={rawAccounts.length}
              quarantinedCount={stats.quarantine?.quarantined_count || 0}
              isSaving={clusterSaving}
              onSaveCluster={saveClusterConfig}
              onResetQuarantine={handleResetQuarantine}
              onOpenVpsGuide={() => setActiveTab("guide")}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 7: A-TO-Z LINUX VPS & HOSTING GUIDE */}
        {/* ========================================================= */}
        {activeTab === "guide" && (
          <VpsGuideView
            onBack={() => setActiveTab("hub")}
            onCopy={copyToClipboard}
            onOpenCluster={() => setActiveTab("cluster")}
          />
        )}
      </main>

      {/* ========================================================= */}
      {/* IN-APP CONFIRMATION MODAL: DELETE SINGLE ACCOUNT (Fixed!) */}
      {/* ========================================================= */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-base text-slate-100">
                অ্যাকাউন্ট ডিলিট নিশ্চিতকরণ
              </h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              আপনি কি নিশ্চিত যে এই অ্যাকাউন্টটি পুরোপুরি মুছে ফেলতে চান?
            </p>

            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 font-mono text-xs space-y-1">
              <div className="text-slate-400">
                আইডি / UID: <strong className="text-amber-400">{deleteTarget.uid || deleteTarget.name}</strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl cursor-pointer"
              >
                বাতিল (Cancel)
              </button>
              <button
                type="button"
                disabled={isActionLoading}
                onClick={executeDeleteAccount}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl shadow-lg cursor-pointer disabled:opacity-50"
              >
                {isActionLoading ? "মুছে ফেলা হচ্ছে..." : "মুছে ফেলুন (Delete Now)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* IN-APP CONFIRMATION MODAL: CLEAR ALL ACCOUNTS */}
      {/* ========================================================= */}
      {showClearAllModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-base text-slate-100">
                সব অ্যাকাউন্ট মুছে ফেলবেন?
              </h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              আপনার সেভ করা সব ({rawAccounts.length} টি) অ্যাকাউন্ট এবং ডেমো আইডি মুছে ফেলা হবে। আপনি একদম ফ্রেশ লিস্ট পাবেন।
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowClearAllModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isActionLoading}
                onClick={executeClearAllAccounts}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl shadow-lg cursor-pointer disabled:opacity-50"
              >
                সব মুছুন (Clear All)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* GUILD CODE INPUT MODAL */}
      {/* ========================================================= */}
      {showGuildModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-base text-slate-100 flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-400" />
                <span>টার্গেট গিল্ড কোড সেভ করুন</span>
              </h3>
              <button onClick={() => setShowGuildModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGuildId} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Free Fire Guild ID
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: 3105331459"
                  value={guildInput}
                  onChange={(e) => setGuildInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-amber-400 font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  সার্ভার রিজিয়ন (Default: BD - বাংলাদেশ)
                </label>
                <select
                  value={selectedServerRegion}
                  onChange={(e) => setSelectedServerRegion(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
                >
                  {REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-400 mt-1">
                  বাংলাদেশ সার্ভারের গিল্ডের জন্য অবশ্যই <b>BD</b> সিলেক্ট রাখবেন।
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowGuildModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-xl"
                >
                  Save Guild ID
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* BULK PASTE REAL ACCOUNTS MODAL */}
      {/* ========================================================= */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <ClipboardPaste className="w-5 h-5 text-amber-400" />
                <span>রিয়েল গেস্ট অ্যাকাউন্ট পেস্ট করুন</span>
              </h3>
              <button onClick={() => setShowBulkModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400">
              প্রতি লাইনে একটি করে <code className="text-amber-400 font-bold">UID:Password</code> পেস্ট করুন।
            </p>

            <form onSubmit={handleBulkImport} className="space-y-4">
              <textarea
                required
                rows={7}
                placeholder={`8317389851:PASSWORD_HERE\n8317389858:PASSWORD_HERE\n8317389850:PASSWORD_HERE\n8317389869:PASSWORD_HERE`}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-emerald-400 font-mono focus:outline-none focus:border-amber-500"
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-xl"
                >
                  Save Real Accounts
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* ADD SINGLE ACCOUNT MODAL */}
      {/* ========================================================= */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-base text-slate-100">
                সিঙ্গেল অ্যাকাউন্ট যোগ করুন
              </h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-[11px] text-amber-300 leading-relaxed">
              💡 <b>গুরুত্বপূর্ণ তথ্য:</b> গেমের মূল পার্সোনাল প্রোফাইল আইডি দিয়ে পাসওয়ার্ড হিসেবে <code>FFFZ</code> দিলে গ্যারেনা এক্সেস দেয় না (OAuth Failed আসবে)। এখানে টারমেক্স থেকে পাওয়া আসল গেস্ট অ্যাকাউন্টের UID ও পাসওয়ার্ড (বা হ্যাশ) দিন।
            </div>

            <form onSubmit={handleAddAccount} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Guest Account UID</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 8317389851"
                  value={newUid}
                  onChange={(e) => setNewUid(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Password</label>
                <input
                  type="text"
                  required
                  placeholder="Password or Hash"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-500 text-black font-bold rounded-xl"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
