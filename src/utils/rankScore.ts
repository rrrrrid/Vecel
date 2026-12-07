export type BrRankTierKey =
  | "unsynced"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "diamond"
  | "heroic"
  | "master"
  | "grandmaster";

export interface BrRankTierInfo {
  tierKey: BrRankTierKey;
  label: string;
  shortLabel: string;
  rankScore: number;
  isSynced: boolean;
}

export interface RawAccountTelemetryInput {
  uid?: string;
  account_id?: string;
  auth_uid?: string;
  name?: string;
  nickname?: string;
  token?: string;
  region?: string;
  clan_id?: string;
  level?: number;
  exp?: number;
  current_exp?: number;
  initial_exp?: number;
  gained_exp?: number;
  matches?: number;
  matches_played?: number;
  rank_score?: number;
  br_rank_id?: number;
  likes?: number;
  status?: string;
  is_paused?: boolean;
  last_match_time?: string;
  last_sync_at?: string;
  created_at?: string;
}

export interface NormalizedBotTelemetry {
  uid: string;
  auth_uid: string;
  nickname: string;
  region: string;
  level: number;
  exp: number;
  initial_exp: number;
  gained_exp: number;
  matches: number;
  rank_score: number;
  br_rank_id: number;
  rank_tier: string;
  rank_tier_key: BrRankTierKey;
  likes: number;
  status: string;
  is_paused: boolean;
  last_match_time: string;
  last_sync_at: string;
  created_at?: string;
}

export interface PersistedStatsFile {
  total_matches?: number;
  total_matches_started?: number;
  total_gained_exp?: number;
  updated_at?: string;
  accounts?: Record<string, RawAccountTelemetryInput> | RawAccountTelemetryInput[];
}

export interface MergedBotStatsResult {
  total_accounts: number;
  active_accounts: number;
  total_matches: number;
  total_matches_started: number;
  total_active_matches: number;
  total_gained_exp: number;
  uptime: number;
  exp_per_hour: number;
  matches_per_hour: number;
  accounts: NormalizedBotTelemetry[];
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

function toSafeInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.floor(parsed));
    }
  }
  return fallback;
}

const BR_RANK_ID_MAP: Record<number, { tierKey: BrRankTierKey; label: string; shortLabel: string }> = {
  301: { tierKey: "bronze", label: "Bronze I", shortLabel: "Bronze I" },
  302: { tierKey: "bronze", label: "Bronze II", shortLabel: "Bronze II" },
  303: { tierKey: "bronze", label: "Bronze III", shortLabel: "Bronze III" },
  304: { tierKey: "silver", label: "Silver I", shortLabel: "Silver I" },
  305: { tierKey: "silver", label: "Silver II", shortLabel: "Silver II" },
  306: { tierKey: "silver", label: "Silver III", shortLabel: "Silver III" },
  307: { tierKey: "gold", label: "Gold I", shortLabel: "Gold I" },
  308: { tierKey: "gold", label: "Gold II", shortLabel: "Gold II" },
  309: { tierKey: "gold", label: "Gold III", shortLabel: "Gold III" },
  310: { tierKey: "gold", label: "Gold IV", shortLabel: "Gold IV" },
  311: { tierKey: "platinum", label: "Platinum I", shortLabel: "Plat I" },
  312: { tierKey: "platinum", label: "Platinum II", shortLabel: "Plat II" },
  313: { tierKey: "platinum", label: "Platinum III", shortLabel: "Plat III" },
  314: { tierKey: "platinum", label: "Platinum IV", shortLabel: "Plat IV" },
  315: { tierKey: "diamond", label: "Diamond I", shortLabel: "Dia I" },
  316: { tierKey: "diamond", label: "Diamond II", shortLabel: "Dia II" },
  317: { tierKey: "diamond", label: "Diamond III", shortLabel: "Dia III" },
  318: { tierKey: "diamond", label: "Diamond IV", shortLabel: "Dia IV" },
  319: { tierKey: "heroic", label: "Heroic", shortLabel: "Heroic" },
  320: { tierKey: "master", label: "Master", shortLabel: "Master" },
  321: { tierKey: "grandmaster", label: "Grandmaster", shortLabel: "GM" },
};

export function getBrRankTier(
  rankScore?: number | null,
  brRankId?: number | null
): BrRankTierInfo {
  const score = toSafeInt(rankScore, 0);
  const rankId = toSafeInt(brRankId, 0);

  if (score <= 0) {
    if (rankId > 0 && BR_RANK_ID_MAP[rankId]) {
      const m = BR_RANK_ID_MAP[rankId];
      return {
        tierKey: m.tierKey,
        label: m.label,
        shortLabel: m.shortLabel,
        rankScore: 0,
        isSynced: true,
      };
    }
    return {
      tierKey: "unsynced",
      label: "সিঙ্ক বাকি",
      shortLabel: "--",
      rankScore: 0,
      isSynced: false,
    };
  }

  if (score >= 6000) {
    return { tierKey: "grandmaster", label: "Grandmaster", shortLabel: "GM", rankScore: score, isSynced: true };
  }
  if (score >= 4000) {
    return { tierKey: "master", label: "Master", shortLabel: "Master", rankScore: score, isSynced: true };
  }
  if (score >= 3200) {
    return { tierKey: "heroic", label: "Heroic", shortLabel: "Heroic", rankScore: score, isSynced: true };
  }
  if (score >= 2600) {
    const sub = score >= 3050 ? "IV" : score >= 2900 ? "III" : score >= 2750 ? "II" : "I";
    return { tierKey: "diamond", label: `Diamond ${sub}`, shortLabel: `Dia ${sub}`, rankScore: score, isSynced: true };
  }
  if (score >= 2100) {
    const sub = score >= 2475 ? "IV" : score >= 2350 ? "III" : score >= 2225 ? "II" : "I";
    return { tierKey: "platinum", label: `Platinum ${sub}`, shortLabel: `Plat ${sub}`, rankScore: score, isSynced: true };
  }
  if (score >= 1600) {
    const sub = score >= 1975 ? "IV" : score >= 1850 ? "III" : score >= 1725 ? "II" : "I";
    return { tierKey: "gold", label: `Gold ${sub}`, shortLabel: `Gold ${sub}`, rankScore: score, isSynced: true };
  }
  if (score >= 1300) {
    const sub = score >= 1500 ? "III" : score >= 1400 ? "II" : "I";
    return { tierKey: "silver", label: `Silver ${sub}`, shortLabel: `Silver ${sub}`, rankScore: score, isSynced: true };
  }
  if (score >= 1000) {
    const sub = score >= 1200 ? "III" : score >= 1100 ? "II" : "I";
    return { tierKey: "bronze", label: `Bronze ${sub}`, shortLabel: `Bronze ${sub}`, rankScore: score, isSynced: true };
  }
  return { tierKey: "bronze", label: "Bronze I", shortLabel: "Bronze I", rankScore: score, isSynced: true };
}

function buildLookupMap(
  items: RawAccountTelemetryInput[] | Record<string, RawAccountTelemetryInput> | undefined | null
): Map<string, RawAccountTelemetryInput> {
  const map = new Map<string, RawAccountTelemetryInput>();
  if (!items) return map;

  const list = Array.isArray(items)
    ? items
    : Object.entries(items).map(([k, v]) => ({ uid: k, ...(v || {}) }));

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const keys = [item.uid, item.auth_uid, item.account_id]
      .map((k) => (k != null ? String(k).trim() : ""))
      .filter(Boolean);
    for (const key of keys) {
      map.set(key, item);
    }
  }
  return map;
}

function findMatch(
  acc: RawAccountTelemetryInput,
  idx: number,
  lookup: Map<string, RawAccountTelemetryInput>
): RawAccountTelemetryInput | undefined {
  const keys = [
    acc.uid,
    acc.account_id,
    acc.auth_uid,
    acc.token ? `tok_${acc.token.slice(0, 8)}` : undefined,
    `acc_${idx + 1}`,
  ]
    .map((k) => (k != null ? String(k).trim() : ""))
    .filter(Boolean);

  for (const key of keys) {
    const hit = lookup.get(key);
    if (hit) return hit;
  }
  return undefined;
}

export function mergeBotStatsTelemetry(params: {
  accountsList: RawAccountTelemetryInput[];
  liveStats?: any;
  persistedStats?: PersistedStatsFile | null;
  isRunning: boolean;
  uptime: number;
}): MergedBotStatsResult {
  const { accountsList, liveStats, persistedStats, isRunning, uptime } = params;
  const liveAccounts: RawAccountTelemetryInput[] = Array.isArray(liveStats?.accounts)
    ? liveStats.accounts
    : [];
  const liveMap = buildLookupMap(liveAccounts);
  const persistedMap = buildLookupMap(persistedStats?.accounts);

  const normalized: NormalizedBotTelemetry[] = accountsList.map((acc, idx) => {
    const baseUid = acc.uid
      ? String(acc.uid).trim()
      : acc.token
      ? `tok_${acc.token.slice(0, 8)}`
      : `acc_${idx + 1}`;
    const live = findMatch(acc, idx, liveMap);
    const saved = findMatch(acc, idx, persistedMap);

    const level = Math.max(
      1,
      toSafeInt(live?.level, 0) ||
        toSafeInt(saved?.level, 0) ||
        toSafeInt(acc.level, 1)
    );
    const liveExp = toSafeInt(live?.current_exp ?? live?.exp, 0);
    const savedExp = toSafeInt(saved?.exp ?? saved?.current_exp, 0);
    const accExp = toSafeInt(acc.exp ?? acc.current_exp, 0);
    const exp = Math.max(liveExp, savedExp, accExp);

    const initialExp =
      toSafeInt(live?.initial_exp, 0) ||
      toSafeInt(saved?.initial_exp, 0) ||
      toSafeInt(acc.initial_exp, 0) ||
      exp;

    const gainedExp = Math.max(
      toSafeInt(live?.gained_exp, 0),
      toSafeInt(saved?.gained_exp, 0),
      toSafeInt(acc.gained_exp, 0),
      exp > initialExp ? exp - initialExp : 0
    );

    const matches = Math.max(
      toSafeInt(live?.matches ?? live?.matches_played, 0),
      toSafeInt(saved?.matches ?? saved?.matches_played, 0),
      toSafeInt(acc.matches ?? acc.matches_played, 0)
    );

    const rankScore = Math.max(
      toSafeInt(live?.rank_score, 0),
      toSafeInt(saved?.rank_score, 0),
      toSafeInt(acc.rank_score, 0)
    );

    const brRankId =
      toSafeInt(live?.br_rank_id, 0) ||
      toSafeInt(saved?.br_rank_id, 0) ||
      toSafeInt(acc.br_rank_id, 0);

    const tierInfo = getBrRankTier(rankScore, brRankId);
    const nickname =
      (live?.nickname && String(live.nickname).trim()) ||
      (saved?.nickname && String(saved.nickname).trim()) ||
      acc.nickname ||
      acc.name ||
      `FFFZ_${baseUid.slice(-4)}`;

    const status = isRunning
      ? (live?.status ? String(live.status) : "STARTING")
      : "OFFLINE";

    return {
      uid: baseUid,
      auth_uid: String(live?.auth_uid || saved?.auth_uid || acc.account_id || baseUid),
      nickname,
      region: String(live?.region || saved?.region || acc.region || "BD"),
      level,
      exp,
      initial_exp: initialExp,
      gained_exp: gainedExp,
      matches,
      rank_score: rankScore,
      br_rank_id: brRankId,
      rank_tier: tierInfo.label,
      rank_tier_key: tierInfo.tierKey,
      likes: Math.max(
        toSafeInt(live?.likes, 0),
        toSafeInt(saved?.likes, 0),
        toSafeInt(acc.likes, 0)
      ),
      status,
      is_paused: Boolean(live?.is_paused ?? acc.is_paused ?? false),
      last_match_time: String(live?.last_match_time || saved?.last_match_time || ""),
      last_sync_at: String(live?.last_sync_at || saved?.last_sync_at || ""),
      created_at: acc.created_at,
    };
  });

  const sumMatches = normalized.reduce((sum, a) => sum + a.matches, 0);
  const sumGainedExp = normalized.reduce((sum, a) => sum + a.gained_exp, 0);

  const totalMatches = Math.max(
    toSafeInt(liveStats?.total_matches, 0),
    toSafeInt(persistedStats?.total_matches, 0),
    sumMatches
  );
  const totalGainedExp = Math.max(
    toSafeInt(liveStats?.total_gained_exp, 0),
    toSafeInt(persistedStats?.total_gained_exp, 0),
    sumGainedExp
  );
  const totalMatchesStarted = Math.max(
    toSafeInt(liveStats?.total_matches_started, 0),
    toSafeInt(persistedStats?.total_matches_started, 0),
    totalMatches
  );

  const effectiveUptime = Math.max(
    toSafeInt(liveStats?.uptime, 0),
    toSafeInt(uptime, 0)
  );
  const hours = effectiveUptime > 0 ? Math.max(0.016, effectiveUptime / 3600) : 0;

  return {
    total_accounts: normalized.length,
    active_accounts: normalized.filter((a) => a.status !== "OFFLINE" && !a.is_paused).length || normalized.length,
    total_matches: totalMatches,
    total_matches_started: totalMatchesStarted,
    total_active_matches: toSafeInt(liveStats?.total_active_matches, 0),
    total_gained_exp: totalGainedExp,
    uptime: effectiveUptime,
    exp_per_hour:
      toSafeInt(liveStats?.exp_per_hour, 0) ||
      (hours > 0 ? Math.round(totalGainedExp / hours) : 0),
    matches_per_hour:
      toSafeInt(liveStats?.matches_per_hour, 0) ||
      (hours > 0 ? Math.round(totalMatches / hours) : 0),
    accounts: normalized,
    bot_running: isRunning,
    creating: Boolean(liveStats?.creating ?? false),
    create_progress: Array.isArray(liveStats?.create_progress) ? liveStats.create_progress : [],
    team_size: toSafeInt(liveStats?.team_size, 0) || normalized.length,
    team_code: liveStats?.team_code,
    leader_uid: liveStats?.leader_uid,
    quarantine: liveStats?.quarantine,
  };
}

export function resolveAccountTelemetry(
  acc: RawAccountTelemetryInput,
  idx: number,
  statsAccounts: RawAccountTelemetryInput[] = [],
  liveBots: RawAccountTelemetryInput[] = []
): NormalizedBotTelemetry {
  const merged = mergeBotStatsTelemetry({
    accountsList: [acc],
    liveStats: {
      accounts: [...liveBots, ...statsAccounts],
    },
    persistedStats: null,
    isRunning: true,
    uptime: 0,
  });
  return (
    merged.accounts[0] || {
      uid: acc.uid || `acc_${idx + 1}`,
      auth_uid: acc.auth_uid || acc.account_id || acc.uid || `acc_${idx + 1}`,
      nickname: acc.nickname || acc.name || `Bot_${idx + 1}`,
      region: acc.region || "BD",
      level: Math.max(1, toSafeInt(acc.level, 1)),
      exp: toSafeInt(acc.exp, 0),
      initial_exp: toSafeInt(acc.initial_exp, 0),
      gained_exp: toSafeInt(acc.gained_exp, 0),
      matches: toSafeInt(acc.matches ?? acc.matches_played, 0),
      rank_score: toSafeInt(acc.rank_score, 0),
      br_rank_id: toSafeInt(acc.br_rank_id, 0),
      rank_tier: getBrRankTier(acc.rank_score, acc.br_rank_id).label,
      rank_tier_key: getBrRankTier(acc.rank_score, acc.br_rank_id).tierKey,
      likes: toSafeInt(acc.likes, 0),
      status: acc.status || "OFFLINE",
      is_paused: Boolean(acc.is_paused),
      last_match_time: acc.last_match_time || "",
      last_sync_at: acc.last_sync_at || "",
      created_at: acc.created_at,
    }
  );
}
