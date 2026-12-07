export type GuildWarsOverrideMode = "auto" | "guild_wars" | "normal";
export type ActiveMatchMode = "guild_wars" | "normal" | "clash_squad" | "lone_wolf";
export type GamePlaylistMode =
  | "auto_glory"
  | "lone_wolf"
  | "clash_squad"
  | "br_normal"
  | "br_ranked"
  | "br_squad";

export interface PlaylistMeta {
  key: Exclude<GamePlaylistMode, "br_squad">;
  shortLabelBn: string;
  labelBn: string;
  descriptionBn: string;
  modeId: number;
  badgeText: string;
}

export const GAME_PLAYLIST_META: PlaylistMeta[] = [
  {
    key: "clash_squad",
    shortLabelBn: "Clash Squad",
    labelBn: "Clash Squad (Mode 15)",
    descriptionBn: "সব বট শুধু Clash Squad খেলবে",
    modeId: 15,
    badgeText: "Strict CS",
  },
  {
    key: "lone_wolf",
    shortLabelBn: "Lone Wolf",
    labelBn: "Lone Wolf (Mode 43)",
    descriptionBn: "সব বট শুধু Lone Wolf খেলবে",
    modeId: 43,
    badgeText: "Strict LW",
  },
  {
    key: "br_normal",
    shortLabelBn: "BR Classic",
    labelBn: "Battle Royale Classic",
    descriptionBn: "সব বট শুধু Normal BR খেলবে",
    modeId: 1,
    badgeText: "Classic BR",
  },
  {
    key: "br_ranked",
    shortLabelBn: "BR Ranked",
    labelBn: "BR Ranked (Auto)",
    descriptionBn: "সব বট অটো BR Ranked খেলবে",
    modeId: 1,
    badgeText: "Auto Ranked",
  },
  {
    key: "auto_glory",
    shortLabelBn: "Auto (CS→LW)",
    labelBn: "Auto Glory (CS → LW)",
    descriptionBn: "Lv 1–2 এ CS, Lv 3+ এ LW",
    modeId: 43,
    badgeText: "Auto Mix",
  },
];

export interface GuildWarsConfig {
  enabled: boolean;
  gamePlaylist: GamePlaylistMode;
  days: number[]; // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  timezone: string; // e.g. "Asia/Dhaka"
  overrideMode: GuildWarsOverrideMode;
  autoJoinGuild: boolean;
  gwLobbyCode: number;
  gwStartCode: number;
  gwModeId: number;
  gwMapId: number;
  gwCustomStartHex: string;
}

export interface WeekdayInfo {
  index: number;
  shortBn: string;
  fullBn: string;
  shortEn: string;
}

export const WEEKDAY_META: WeekdayInfo[] = [
  { index: 0, shortBn: "রবি", fullBn: "রবিবার", shortEn: "Sun" },
  { index: 1, shortBn: "সোম", fullBn: "সোমবার", shortEn: "Mon" },
  { index: 2, shortBn: "মঙ্গল", fullBn: "মঙ্গলবার", shortEn: "Tue" },
  { index: 3, shortBn: "বুধ", fullBn: "বুধবার", shortEn: "Wed" },
  { index: 4, shortBn: "বৃহঃ", fullBn: "বৃহস্পতিবার", shortEn: "Thu" },
  { index: 5, shortBn: "শুক্র", fullBn: "শুক্রবার", shortEn: "Fri" },
  { index: 6, shortBn: "শনি", fullBn: "শনিবার", shortEn: "Sat" },
];

export const DEFAULT_GUILD_WARS_DAYS = [3, 5, 6]; // Wed, Fri, Sat

export const DEFAULT_GUILD_WARS_CONFIG: GuildWarsConfig = {
  enabled: true,
  gamePlaylist: "auto_glory",
  days: [...DEFAULT_GUILD_WARS_DAYS],
  startTime: "00:00",
  endTime: "23:59",
  timezone: "Asia/Dhaka",
  overrideMode: "auto",
  autoJoinGuild: true,
  gwLobbyCode: 123,
  gwStartCode: 410,
  gwModeId: 1,
  gwMapId: 1,
  gwCustomStartHex: "",
};

const EN_SHORT_TO_DAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function sanitizeTimeString(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function sanitizePositiveInt(value: unknown, fallback: number, min = 1, max = 999999): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.trunc(num);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

export function sanitizeHexString(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/[\s:-]+/g, "").toLowerCase();
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-f]+$/.test(cleaned)) {
    return "";
  }
  return cleaned;
}

export function normalizeGuildWarsConfig(input?: Partial<GuildWarsConfig> | null): GuildWarsConfig {
  const raw = input && typeof input === "object" ? input : {};
  const overrideRaw = raw.overrideMode;
  const overrideMode: GuildWarsOverrideMode =
    overrideRaw === "guild_wars" || overrideRaw === "normal" || overrideRaw === "auto"
      ? overrideRaw
      : "auto";

  const playlistRaw = raw.gamePlaylist;
  const gamePlaylist: GamePlaylistMode =
    playlistRaw === "auto_glory" ||
    playlistRaw === "lone_wolf" ||
    playlistRaw === "clash_squad" ||
    playlistRaw === "br_normal" ||
    playlistRaw === "br_ranked" ||
    playlistRaw === "br_squad"
      ? playlistRaw
      : DEFAULT_GUILD_WARS_CONFIG.gamePlaylist;

  let days: number[];
  if (Array.isArray(raw.days)) {
    const valid = Array.from(
      new Set(
        raw.days
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    days = valid;
  } else {
    days = [...DEFAULT_GUILD_WARS_DAYS];
  }

  const timezone =
    typeof raw.timezone === "string" && raw.timezone.trim().length > 0
      ? raw.timezone.trim()
      : DEFAULT_GUILD_WARS_CONFIG.timezone;

  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_GUILD_WARS_CONFIG.enabled,
    gamePlaylist,
    days,
    startTime: sanitizeTimeString(raw.startTime, DEFAULT_GUILD_WARS_CONFIG.startTime),
    endTime: sanitizeTimeString(raw.endTime, DEFAULT_GUILD_WARS_CONFIG.endTime),
    timezone,
    overrideMode,
    autoJoinGuild:
      raw.autoJoinGuild !== undefined
        ? Boolean(raw.autoJoinGuild)
        : DEFAULT_GUILD_WARS_CONFIG.autoJoinGuild,
    gwLobbyCode: sanitizePositiveInt(raw.gwLobbyCode, DEFAULT_GUILD_WARS_CONFIG.gwLobbyCode),
    gwStartCode: sanitizePositiveInt(raw.gwStartCode, DEFAULT_GUILD_WARS_CONFIG.gwStartCode),
    gwModeId: sanitizePositiveInt(raw.gwModeId, DEFAULT_GUILD_WARS_CONFIG.gwModeId, 1, 9999),
    gwMapId: sanitizePositiveInt(raw.gwMapId, DEFAULT_GUILD_WARS_CONFIG.gwMapId, 1, 9999),
    gwCustomStartHex: sanitizeHexString(raw.gwCustomStartHex),
  };
}

export interface ResolvedBotPlaylist {
  resolvedPlaylist: "clash_squad" | "lone_wolf" | "br_normal" | "br_ranked" | "br_squad";
  modeId: number;
  labelBn: string;
  isSoloFastMode: boolean;
}

export function resolvePlaylistForLevel(
  configInput?: Partial<GuildWarsConfig> | null,
  accountLevel: number = 1
): ResolvedBotPlaylist {
  const cfg = normalizeGuildWarsConfig(configInput);
  const lvl = Number.isFinite(accountLevel) ? Math.max(1, Math.trunc(accountLevel)) : 1;

  if (cfg.gamePlaylist === "clash_squad") {
    return {
      resolvedPlaylist: "clash_squad",
      modeId: 15,
      labelBn: "Clash Squad (Mode 15)",
      isSoloFastMode: true,
    };
  }
  if (cfg.gamePlaylist === "lone_wolf") {
    return {
      resolvedPlaylist: "lone_wolf",
      modeId: 43,
      labelBn: "Lone Wolf (Mode 43)",
      isSoloFastMode: true,
    };
  }
  if (cfg.gamePlaylist === "br_normal") {
    return {
      resolvedPlaylist: "br_normal",
      modeId: 1,
      labelBn: "BR Classic (Normal)",
      isSoloFastMode: false,
    };
  }
  if (cfg.gamePlaylist === "br_ranked") {
    return {
      resolvedPlaylist: "br_ranked",
      modeId: cfg.gwModeId,
      labelBn: "BR Ranked (Auto)",
      isSoloFastMode: false,
    };
  }
  if (cfg.gamePlaylist === "auto_glory") {
    if (lvl >= 3) {
      return {
        resolvedPlaylist: "lone_wolf",
        modeId: 43,
        labelBn: "Auto → Lone Wolf (43)",
        isSoloFastMode: true,
      };
    }
    return {
      resolvedPlaylist: "clash_squad",
      modeId: 15,
      labelBn: "Auto → Clash Squad (15)",
      isSoloFastMode: true,
    };
  }
  return {
    resolvedPlaylist: "br_squad",
    modeId: 1,
    labelBn: "BR Squad / Guild Wars",
    isSoloFastMode: false,
  };
}

export interface ZonedClockParts {
  dayIndex: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  minuteOfDay: number;
  timeLabel: string;
  dayMeta: WeekdayInfo;
  timezone: string;
}

export function getZonedClockParts(
  now: Date = new Date(),
  timezone: string = "Asia/Dhaka"
): ZonedClockParts {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = fmt.formatToParts(now);
    const wd = parts.find((p) => p.type === "weekday")?.value || "Sun";
    const hRaw = Number(parts.find((p) => p.type === "hour")?.value || "0");
    const mRaw = Number(parts.find((p) => p.type === "minute")?.value || "0");
    const hour = hRaw === 24 ? 0 : hRaw;
    const minute = mRaw;
    const dayIndex = EN_SHORT_TO_DAY_INDEX[wd] ?? now.getUTCDay();
    return {
      dayIndex,
      hour,
      minute,
      minuteOfDay: hour * 60 + minute,
      timeLabel: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      dayMeta: WEEKDAY_META[dayIndex],
      timezone,
    };
  } catch {
    // Fallback fixed UTC+6 (Bangladesh Standard Time)
    const dhakaMs = now.getTime() + 6 * 60 * 60 * 1000;
    const d = new Date(dhakaMs);
    const dayIndex = d.getUTCDay();
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    return {
      dayIndex,
      hour,
      minute,
      minuteOfDay: hour * 60 + minute,
      timeLabel: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      dayMeta: WEEKDAY_META[dayIndex],
      timezone: "Asia/Dhaka",
    };
  }
}

export interface GuildWarsEvaluation {
  activeMode: ActiveMatchMode;
  gamePlaylist: GamePlaylistMode;
  isFastGloryMode: boolean;
  isGuildWars: boolean;
  isScheduledDay: boolean;
  reason:
    | "override_guild_wars"
    | "override_normal"
    | "disabled"
    | "scheduled_day_active"
    | "outside_schedule";
  clock: ZonedClockParts;
  activeDaysBn: string;
  normalDaysBn: string;
  activeModeLabelBn: string;
  activePlaylistLabelBn: string;
  nextWindowLabelBn: string;
  lobbyCode: number;
  startCode: number;
  modeId: number;
  effectiveModeId: number;
  mapId: number;
  customStartHex: string;
  config: GuildWarsConfig;
}

export function evaluateGuildWarsSchedule(
  configInput?: Partial<GuildWarsConfig> | null,
  now: Date = new Date()
): GuildWarsEvaluation {
  const cfg = normalizeGuildWarsConfig(configInput);
  const clock = getZonedClockParts(now, cfg.timezone);
  const startMin = parseMinutes(cfg.startTime);
  const endMin = parseMinutes(cfg.endTime);

  const scheduledDaySet = new Set(cfg.days);
  const prevDayIndex = (clock.dayIndex + 6) % 7;

  let withinScheduleWindow = false;
  let isScheduledDay = scheduledDaySet.has(clock.dayIndex);

  if (cfg.days.length > 0) {
    if (startMin <= endMin) {
      withinScheduleWindow =
        isScheduledDay && clock.minuteOfDay >= startMin && clock.minuteOfDay <= endMin;
    } else {
      // Overnight schedule (e.g., 21:00 to 02:00 next morning)
      const activeFromToday = isScheduledDay && clock.minuteOfDay >= startMin;
      const activeFromYesterday =
        scheduledDaySet.has(prevDayIndex) && clock.minuteOfDay <= endMin;
      withinScheduleWindow = activeFromToday || activeFromYesterday;
      if (activeFromYesterday) isScheduledDay = true;
    }
  }

  let activeMode: ActiveMatchMode = "normal";
  let reason: GuildWarsEvaluation["reason"] = "outside_schedule";

  if (cfg.gamePlaylist === "br_normal") {
    activeMode = "normal";
    reason = "override_normal";
  } else if (cfg.gamePlaylist === "br_ranked") {
    activeMode = "guild_wars";
    reason = "override_guild_wars";
  } else if (cfg.overrideMode === "guild_wars") {
    activeMode = "guild_wars";
    reason = "override_guild_wars";
  } else if (cfg.overrideMode === "normal") {
    activeMode = "normal";
    reason = "override_normal";
  } else if (!cfg.enabled) {
    activeMode = "normal";
    reason = "disabled";
  } else if (withinScheduleWindow) {
    activeMode = "guild_wars";
    reason = "scheduled_day_active";
  }

  const activeDaysBn =
    cfg.days.length > 0
      ? cfg.days.map((idx) => WEEKDAY_META[idx]?.shortBn || "").join(", ")
      : "নেই";

  const normalDaysBn = WEEKDAY_META.filter((d) => !scheduledDaySet.has(d.index))
    .map((d) => d.shortBn)
    .join(", ");

  let nextWindowLabelBn = "শিডিউল বন্ধ";
  if (cfg.gamePlaylist === "auto_glory") {
    nextWindowLabelBn = "Lv 1–2: CS (15) · Lv 3+: LW (43)";
  } else if (cfg.gamePlaylist === "lone_wolf") {
    nextWindowLabelBn = "সব বট শুধু Lone Wolf (43)";
  } else if (cfg.gamePlaylist === "clash_squad") {
    nextWindowLabelBn = "সব বট শুধু Clash Squad (15)";
  } else if (cfg.gamePlaylist === "br_normal") {
    nextWindowLabelBn = "সব বট শুধু Normal BR (123 / 410)";
  } else if (cfg.gamePlaylist === "br_ranked") {
    const hasCustomCodes =
      Boolean(cfg.gwCustomStartHex) || cfg.gwLobbyCode !== 123 || cfg.gwStartCode !== 410;
    nextWindowLabelBn = hasCustomCodes
      ? `সব বট অটো BR Ranked (Lobby ${cfg.gwLobbyCode} · Start ${cfg.gwStartCode})`
      : "সব বট অটো BR Ranked মোডে খেলবে";
  } else if (cfg.overrideMode === "guild_wars") {
    nextWindowLabelBn = "সর্বদা Guild Wars চালু";
  } else if (cfg.overrideMode === "normal") {
    nextWindowLabelBn = "সর্বদা Normal BR চালু";
  } else if (cfg.enabled && cfg.days.length > 0) {
    if (activeMode === "guild_wars") {
      nextWindowLabelBn = `${clock.dayMeta.shortBn} · ${cfg.startTime}–${cfg.endTime}`;
    } else {
      let nextDayMeta: WeekdayInfo | null = null;
      for (let offset = 0; offset <= 7; offset++) {
        const cand = (clock.dayIndex + offset) % 7;
        if (!scheduledDaySet.has(cand)) continue;
        if (offset === 0 && clock.minuteOfDay < startMin) {
          nextDayMeta = WEEKDAY_META[cand];
          break;
        }
        if (offset > 0) {
          nextDayMeta = WEEKDAY_META[cand];
          break;
        }
      }
      if (nextDayMeta) {
        nextWindowLabelBn = `পরবর্তী GW: ${nextDayMeta.shortBn} ${cfg.startTime}`;
      }
    }
  }

  const isGuildWars = activeMode === "guild_wars";
  const isFastGloryMode =
    cfg.gamePlaylist === "auto_glory" ||
    cfg.gamePlaylist === "lone_wolf" ||
    cfg.gamePlaylist === "clash_squad";
  const scheduleModeLabelBn =
    cfg.gamePlaylist === "br_normal"
      ? "Battle Royale Classic"
      : cfg.gamePlaylist === "br_ranked"
      ? "BR Ranked (Auto)"
      : isGuildWars
      ? "Guild Wars"
      : "Normal BR";
  const playlistMeta = GAME_PLAYLIST_META.find((p) => p.key === cfg.gamePlaylist);
  const activePlaylistLabelBn = isFastGloryMode
    ? playlistMeta?.labelBn || "Auto Glory"
    : scheduleModeLabelBn;

  const scheduleModeId = isGuildWars ? cfg.gwModeId : 1;
  const effectiveModeId = isFastGloryMode
    ? cfg.gamePlaylist === "clash_squad"
      ? 15
      : 43
    : scheduleModeId;

  return {
    activeMode,
    gamePlaylist: cfg.gamePlaylist,
    isFastGloryMode,
    isGuildWars,
    isScheduledDay,
    reason,
    clock,
    activeDaysBn,
    normalDaysBn,
    activeModeLabelBn: isFastGloryMode ? activePlaylistLabelBn : scheduleModeLabelBn,
    activePlaylistLabelBn,
    nextWindowLabelBn,
    lobbyCode: isGuildWars ? cfg.gwLobbyCode : 123,
    startCode: isGuildWars ? cfg.gwStartCode : 410,
    modeId: scheduleModeId,
    effectiveModeId,
    mapId: isGuildWars ? cfg.gwMapId : 1,
    customStartHex: isGuildWars ? cfg.gwCustomStartHex : "",
    config: cfg,
  };
}
