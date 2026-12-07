export const SQUAD_SIZE = 4;
export const MAX_BOT_GENERATION_COUNT = 50;

export interface SquadAssignment {
  squadNumber: number;
  slotInSquad: number;
  isLeader: boolean;
  roleLabelBn: string;
  shortRoleLabelBn: string;
}

export function getSquadAssignment(index: number, squadSize: number = SQUAD_SIZE): SquadAssignment {
  const safeSize = Math.max(1, Math.floor(squadSize));
  const safeIndex = Math.max(0, Math.floor(index));
  const squadNumber = Math.floor(safeIndex / safeSize) + 1;
  const slotInSquad = (safeIndex % safeSize) + 1;
  const isLeader = slotInSquad === 1;

  return {
    squadNumber,
    slotInSquad,
    isLeader,
    roleLabelBn: isLeader
      ? `স্কোয়াড #${squadNumber} লিডার (Leader)`
      : `স্কোয়াড #${squadNumber} মেম্বার #${slotInSquad}`,
    shortRoleLabelBn: isLeader
      ? `👑 স্কোয়াড #${squadNumber} লিডার`
      : `স্কোয়াড #${squadNumber} মেম্বার #${slotInSquad}`,
  };
}

export function partitionIntoSquads<T>(items: T[], squadSize: number = SQUAD_SIZE): T[][] {
  const safeSize = Math.max(1, Math.floor(squadSize));
  const squads: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    squads.push(items.slice(i, i + safeSize));
  }
  return squads;
}

export function getActiveRunningCount(
  totalAccounts: number,
  isRunning: boolean,
  isGenerating: boolean,
  generatingCount: number = 4
): number {
  if (isRunning) {
    return Math.max(0, totalAccounts);
  }
  if (isGenerating) {
    return Math.max(1, generatingCount);
  }
  return 0;
}

export function clampBotGenerationCount(rawCount: unknown): number {
  const parsed = typeof rawCount === "number" ? rawCount : parseInt(String(rawCount ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 4;
  }
  return Math.max(1, Math.min(MAX_BOT_GENERATION_COUNT, Math.floor(parsed)));
}

export interface GuildFolderEntry {
  id: string;
  label?: string;
  createdAt?: string;
}

export interface GuildAccountLike {
  uid?: string;
  account_id?: string;
  token?: string;
  clan_id?: string;
  joined_guild_id?: string;
  guild_joined?: boolean;
  joined_at?: string;
}

export interface GuildFolderSummary<T extends GuildAccountLike = GuildAccountLike> {
  guildId: string;
  label: string;
  accounts: T[];
  totalBots: number;
  joinedBots: number;
  pendingBots: number;
  squadsCount: number;
  isUnassigned: boolean;
}

export function getEffectiveBotGuildId(acc: GuildAccountLike): string {
  const joined = String(acc.joined_guild_id || "").trim();
  if (acc.guild_joined && joined) {
    return joined;
  }
  return String(acc.clan_id || joined || "").trim();
}

export function isBotJoinedGuild(acc: GuildAccountLike, guildId?: string): boolean {
  if (!acc.guild_joined) return false;
  const joinedId = String(acc.joined_guild_id || acc.clan_id || "").trim();
  if (!joinedId) return false;
  if (guildId) {
    return joinedId === String(guildId).trim();
  }
  return true;
}

export function filterAccountsForGuild<T extends GuildAccountLike>(
  accounts: T[],
  targetGuildId?: string | null
): T[] {
  const cleanTarget = String(targetGuildId || "").trim();
  if (!cleanTarget || cleanTarget === "ALL") {
    return accounts;
  }
  if (cleanTarget === "UNASSIGNED") {
    return accounts.filter((acc) => getEffectiveBotGuildId(acc) === "");
  }
  return accounts.filter((acc) => getEffectiveBotGuildId(acc) === cleanTarget);
}

export function buildGuildFolders<T extends GuildAccountLike>(
  accounts: T[],
  savedFolders: GuildFolderEntry[] = [],
  activeGuildId?: string
): GuildFolderSummary<T>[] {
  const folderMap = new Map<string, { label: string; accounts: T[] }>();

  for (const entry of savedFolders) {
    const id = String(entry?.id || "").trim();
    if (!id) continue;
    folderMap.set(id, {
      label: String(entry.label || "").trim() || `গিল্ড ${id}`,
      accounts: [],
    });
  }

  const activeClean = String(activeGuildId || "").trim();
  if (activeClean && !folderMap.has(activeClean)) {
    folderMap.set(activeClean, {
      label: `গিল্ড ${activeClean}`,
      accounts: [],
    });
  }

  const unassigned: T[] = [];
  for (const acc of accounts) {
    const gid = getEffectiveBotGuildId(acc);
    if (!gid) {
      unassigned.push(acc);
      continue;
    }
    if (!folderMap.has(gid)) {
      folderMap.set(gid, {
        label: `গিল্ড ${gid}`,
        accounts: [],
      });
    }
    folderMap.get(gid)!.accounts.push(acc);
  }

  const summaries: GuildFolderSummary<T>[] = [];
  for (const [guildId, entry] of folderMap.entries()) {
    const joinedBots = entry.accounts.filter((a) => isBotJoinedGuild(a, guildId)).length;
    const totalBots = entry.accounts.length;
    summaries.push({
      guildId,
      label: entry.label,
      accounts: entry.accounts,
      totalBots,
      joinedBots,
      pendingBots: Math.max(0, totalBots - joinedBots),
      squadsCount: Math.ceil(totalBots / SQUAD_SIZE),
      isUnassigned: false,
    });
  }

  if (unassigned.length > 0) {
    summaries.push({
      guildId: "UNASSIGNED",
      label: "গিল্ড ছাড়া বট (Unassigned)",
      accounts: unassigned,
      totalBots: unassigned.length,
      joinedBots: 0,
      pendingBots: unassigned.length,
      squadsCount: Math.ceil(unassigned.length / SQUAD_SIZE),
      isUnassigned: true,
    });
  }

  return summaries;
}
