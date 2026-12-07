export type ClusterProfile = "ultra_safe" | "balanced" | "high_yield";
export type ProxyRotationMode = "per_squad" | "per_account" | "round_robin";

export interface ProxyEntry {
  id: string;
  url: string;
  label: string;
  region: string;
  enabled: boolean;
}

export interface MaskedProxyEntry {
  id: string;
  maskedUrl: string;
  protocol: string;
  host: string;
  label: string;
  region: string;
  enabled: boolean;
}

export interface ClusterSafetyConfig {
  profile: ClusterProfile;
  cooldownMinSec: number;
  cooldownMaxSec: number;
  sessionsBeforeRest: number;
  restMinSec: number;
  restMaxSec: number;
  squadStaggerSec: number;
  consecFailQuarantine: number;
  quarantineCooldownMin: number;
  autoReplaceBanned: boolean;
  proxyRotationMode: ProxyRotationMode;
}

export interface ProxyValidationResult {
  valid: boolean;
  normalized?: string;
  protocol?: "http" | "https" | "socks5";
  host?: string;
  error?: string;
}

export interface ClusterOutputEstimate {
  botCount: number;
  squadCount: number;
  enabledProxies: number;
  botsPerIp: number;
  ipIsolationLevel: "isolated" | "shared" | "single_ip" | "none";
  recommendedVpsTierBn: string;
  estimatedDailyGloryMin: number;
  estimatedDailyGloryMax: number;
  safetyScoreLabelBn: string;
}

export const CLUSTER_PROFILE_PRESETS: Record<
  ClusterProfile,
  Omit<ClusterSafetyConfig, "autoReplaceBanned" | "proxyRotationMode">
> = {
  ultra_safe: {
    profile: "ultra_safe",
    cooldownMinSec: 25,
    cooldownMaxSec: 45,
    sessionsBeforeRest: 5,
    restMinSec: 150,
    restMaxSec: 260,
    squadStaggerSec: 3.5,
    consecFailQuarantine: 3,
    quarantineCooldownMin: 30,
  },
  balanced: {
    profile: "balanced",
    cooldownMinSec: 16,
    cooldownMaxSec: 28,
    sessionsBeforeRest: 7,
    restMinSec: 100,
    restMaxSec: 175,
    squadStaggerSec: 2.5,
    consecFailQuarantine: 4,
    quarantineCooldownMin: 25,
  },
  high_yield: {
    profile: "high_yield",
    cooldownMinSec: 10,
    cooldownMaxSec: 18,
    sessionsBeforeRest: 10,
    restMinSec: 60,
    restMaxSec: 105,
    squadStaggerSec: 1.5,
    consecFailQuarantine: 4,
    quarantineCooldownMin: 20,
  },
};

export const DEFAULT_CLUSTER_CONFIG: ClusterSafetyConfig = {
  ...CLUSTER_PROFILE_PRESETS.ultra_safe,
  autoReplaceBanned: false,
  proxyRotationMode: "per_squad",
};

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function applyClusterPreset(
  profile: ClusterProfile,
  current?: Partial<ClusterSafetyConfig>
): ClusterSafetyConfig {
  const preset =
    CLUSTER_PROFILE_PRESETS[profile] || CLUSTER_PROFILE_PRESETS.ultra_safe;
  return {
    ...preset,
    autoReplaceBanned: Boolean(current?.autoReplaceBanned ?? false),
    proxyRotationMode:
      current?.proxyRotationMode === "per_account" ||
      current?.proxyRotationMode === "round_robin" ||
      current?.proxyRotationMode === "per_squad"
        ? current.proxyRotationMode
        : "per_squad",
  };
}

export function normalizeClusterConfig(input: unknown): ClusterSafetyConfig {
  const raw =
    input && typeof input === "object"
      ? (input as Partial<ClusterSafetyConfig>)
      : {};
  const profile: ClusterProfile =
    raw.profile === "balanced" ||
    raw.profile === "high_yield" ||
    raw.profile === "ultra_safe"
      ? raw.profile
      : "ultra_safe";
  const base = CLUSTER_PROFILE_PRESETS[profile];

  const cooldownMinSec = Math.round(
    clampNumber(raw.cooldownMinSec, base.cooldownMinSec, 5, 120)
  );
  const cooldownMaxSec = Math.max(
    cooldownMinSec,
    Math.round(clampNumber(raw.cooldownMaxSec, base.cooldownMaxSec, 5, 180))
  );
  const sessionsBeforeRest = Math.round(
    clampNumber(raw.sessionsBeforeRest, base.sessionsBeforeRest, 2, 30)
  );
  const restMinSec = Math.round(
    clampNumber(raw.restMinSec, base.restMinSec, 30, 900)
  );
  const restMaxSec = Math.max(
    restMinSec,
    Math.round(clampNumber(raw.restMaxSec, base.restMaxSec, 30, 1200))
  );
  const squadStaggerSec = Number(
    clampNumber(raw.squadStaggerSec, base.squadStaggerSec, 0.5, 20).toFixed(1)
  );
  const consecFailQuarantine = Math.round(
    clampNumber(raw.consecFailQuarantine, base.consecFailQuarantine, 2, 15)
  );
  const quarantineCooldownMin = Math.round(
    clampNumber(raw.quarantineCooldownMin, base.quarantineCooldownMin, 5, 240)
  );
  const proxyRotationMode: ProxyRotationMode =
    raw.proxyRotationMode === "per_account" ||
    raw.proxyRotationMode === "round_robin" ||
    raw.proxyRotationMode === "per_squad"
      ? raw.proxyRotationMode
      : "per_squad";

  return {
    profile,
    cooldownMinSec,
    cooldownMaxSec,
    sessionsBeforeRest,
    restMinSec,
    restMaxSec,
    squadStaggerSec,
    consecFailQuarantine,
    quarantineCooldownMin,
    autoReplaceBanned: Boolean(raw.autoReplaceBanned ?? false),
    proxyRotationMode,
  };
}

function isDisallowedHostnameOrIp(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").trim();
  if (!host) return true;

  if (
    host === "localhost" ||
    host === "ip6-localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv6 loopback / unique local / link-local
  if (
    host === "::1" ||
    host === "::" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("::ffff:127.") ||
    host.startsWith("::ffff:10.") ||
    host.startsWith("::ffff:192.168.")
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  }

  return false;
}

export function validateProxyUrl(raw: string): ProxyValidationResult {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { valid: false, error: "প্রক্সি URL খালি রাখা যাবে না।" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: "সঠিক প্রক্সি ফরম্যাট দিন (যেমন: http://user:pass@1.2.3.4:8080 অথবা socks5://1.2.3.4:1080)",
    };
  }

  const rawProto = parsed.protocol.toLowerCase();
  let protocol: "http" | "https" | "socks5";
  if (rawProto === "http:") protocol = "http";
  else if (rawProto === "https:") protocol = "https";
  else if (rawProto === "socks5:" || rawProto === "socks5h:") protocol = "socks5";
  else {
    return {
      valid: false,
      error: "শুধুমাত্র http://, https:// অথবা socks5:// প্রক্সি সাপোর্টেড।",
    };
  }

  if (!parsed.hostname || isDisallowedHostnameOrIp(parsed.hostname)) {
    return {
      valid: false,
      error: "নিরাপত্তার কারণে localhost বা প্রাইভেট/লোকাল IP প্রক্সি অনুমোদিত নয়। পাবলিক প্রক্সি দিন।",
    };
  }

  const portNum = Number(parsed.port);
  if (!parsed.port || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return {
      valid: false,
      error: "প্রক্সি URL-এ সঠিক পোর্ট নম্বর থাকতে হবে (১–৬৫৫৩৫)।",
    };
  }

  const normalizedProto = protocol;
  const authPart = parsed.username
    ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ""}@`
    : "";
  const hostFormatted = parsed.hostname.includes(":") && !parsed.hostname.startsWith("[")
    ? `[${parsed.hostname}]`
    : parsed.hostname;
  const normalized = `${normalizedProto}://${authPart}${hostFormatted}:${portNum}`;

  return {
    valid: true,
    normalized,
    protocol,
    host: `${parsed.hostname}:${portNum}`,
  };
}

export function maskProxyUrl(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.replace(":", "");
    const user = parsed.username ? decodeURIComponent(parsed.username) : "";
    const auth = user
      ? `${user}${parsed.password ? ":****" : ""}@`
      : "";
    const port = parsed.port ? `:${parsed.port}` : "";
    return `${proto}://${auth}${parsed.hostname}${port}`;
  } catch {
    return "invalid-proxy";
  }
}

export function sanitizeProxies(input: unknown): {
  proxies: ProxyEntry[];
  errors: string[];
} {
  if (!Array.isArray(input)) {
    return { proxies: [], errors: [] };
  }
  const proxies: ProxyEntry[] = [];
  const errors: string[] = [];
  const seenUrls = new Set<string>();

  for (let i = 0; i < input.length; i++) {
    const item = input[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<ProxyEntry>;
    const check = validateProxyUrl(String(obj.url || ""));
    if (!check.valid || !check.normalized) {
      errors.push(`Proxy #${i + 1}: ${check.error || "Invalid proxy"}`);
      continue;
    }
    if (seenUrls.has(check.normalized)) continue;
    seenUrls.add(check.normalized);
    proxies.push({
      id:
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim().slice(0, 48)
          : `px_${i + 1}_${Math.abs(hashString(check.normalized))}`,
      url: check.normalized,
      label: String(obj.label || `Proxy-${proxies.length + 1}`)
        .trim()
        .slice(0, 40),
      region: String(obj.region || "BD")
        .toUpperCase()
        .trim()
        .slice(0, 8),
      enabled: obj.enabled !== false,
    });
  }

  return { proxies, errors };
}

export function toMaskedProxies(proxies: ProxyEntry[]): MaskedProxyEntry[] {
  return proxies.map((p) => {
    const check = validateProxyUrl(p.url);
    return {
      id: p.id,
      maskedUrl: maskProxyUrl(p.url),
      protocol: check.protocol || "http",
      host: check.host || "",
      label: p.label,
      region: p.region,
      enabled: p.enabled,
    };
  });
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return h;
}

export function estimateClusterOutput(
  botCount: number,
  enabledProxies: number,
  profile: ClusterProfile
): ClusterOutputEstimate {
  const safeBots = Math.max(0, Math.floor(botCount));
  const safeProxies = Math.max(0, Math.floor(enabledProxies));
  const squadCount = safeBots > 0 ? Math.ceil(safeBots / 4) : 0;
  const botsPerIp =
    safeBots === 0
      ? 0
      : safeProxies > 0
      ? Number((safeBots / safeProxies).toFixed(1))
      : safeBots;

  let ipIsolationLevel: ClusterOutputEstimate["ipIsolationLevel"] = "none";
  if (safeBots > 0) {
    if (safeProxies === 0) ipIsolationLevel = "single_ip";
    else if (safeProxies >= squadCount) ipIsolationLevel = "isolated";
    else ipIsolationLevel = "shared";
  }

  // Honest BR Squad glory scaling range per squad/day (varies with match completion & server queue)
  const multiplier =
    profile === "high_yield" ? 1.25 : profile === "balanced" ? 1.1 : 1.0;
  const perBotMin = Math.round(1800 * multiplier);
  const perBotMax = Math.round(3200 * multiplier);

  let recommendedVpsTierBn = "২ vCPU / ২ GB RAM (Ubuntu 22.04/24.04)";
  if (safeBots > 28) {
    recommendedVpsTierBn = "৮ vCPU / ১৬ GB RAM (High-Concurrency Ubuntu VPS)";
  } else if (safeBots > 12) {
    recommendedVpsTierBn = "৪ vCPU / ৮ GB RAM (Multi-Squad 24/7 VPS)";
  }

  let safetyScoreLabelBn = "বট যোগ করলে সেফটি স্কোর দেখা যাবে";
  if (safeBots > 0) {
    if (ipIsolationLevel === "isolated" && profile === "ultra_safe") {
      safetyScoreLabelBn = "খুবই নিরাপদ (IP প্রতি সর্বোচ্চ ১টি স্কোয়াড + Ultra Safe)";
    } else if (ipIsolationLevel === "isolated") {
      safetyScoreLabelBn = "নিরাপদ (প্রতি স্কোয়াডে আলাদা প্রক্সি IP)";
    } else if (ipIsolationLevel === "shared") {
      safetyScoreLabelBn = `মাঝারি সুরক্ষা (IP প্রতি ~${botsPerIp}টি বট — আরও প্রক্সি ভালো)`;
    } else if (safeBots <= 4) {
      safetyScoreLabelBn = "সাধারণ মোড (১ স্কোয়াড সিঙ্গেল IP-তে চলছে)";
    } else {
      safetyScoreLabelBn = `সতর্কতা: ${safeBots}টি বট একই IP-তে! রেসিডেন্সিয়াল প্রক্সি দিন`;
    }
  }

  return {
    botCount: safeBots,
    squadCount,
    enabledProxies: safeProxies,
    botsPerIp,
    ipIsolationLevel,
    recommendedVpsTierBn,
    estimatedDailyGloryMin: safeBots * perBotMin,
    estimatedDailyGloryMax: safeBots * perBotMax,
    safetyScoreLabelBn,
  };
}
