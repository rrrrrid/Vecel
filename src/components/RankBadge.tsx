import React from "react";
import { TrendingUp, Shield } from "lucide-react";
import { BrRankTierKey, NormalizedBotTelemetry } from "../utils/rankScore";

interface RankShieldIconProps {
  tierKey: BrRankTierKey;
  size?: number;
  className?: string;
}

const TIER_PALETTE: Record<
  BrRankTierKey,
  { outer: string; inner: string; accent: string; glow: string }
> = {
  grandmaster: {
    outer: "#f59e0b",
    inner: "#991b1b",
    accent: "#fef08a",
    glow: "shadow-amber-500/30",
  },
  master: {
    outer: "#c084fc",
    inner: "#581c87",
    accent: "#f3e8ff",
    glow: "shadow-purple-500/30",
  },
  heroic: {
    outer: "#ef4444",
    inner: "#7f1d1d",
    accent: "#ffffff",
    glow: "shadow-red-500/30",
  },
  diamond: {
    outer: "#22d3ee",
    inner: "#164e63",
    accent: "#cffafe",
    glow: "shadow-cyan-500/25",
  },
  platinum: {
    outer: "#2dd4bf",
    inner: "#134e4a",
    accent: "#ccfbf1",
    glow: "shadow-teal-500/25",
  },
  gold: {
    outer: "#fbbf24",
    inner: "#78350f",
    accent: "#fef3c7",
    glow: "shadow-amber-500/20",
  },
  silver: {
    outer: "#cbd5e1",
    inner: "#334155",
    accent: "#f8fafc",
    glow: "shadow-slate-400/20",
  },
  bronze: {
    outer: "#fb923c",
    inner: "#7c2d12",
    accent: "#ffedd5",
    glow: "shadow-orange-500/20",
  },
  unsynced: {
    outer: "#64748b",
    inner: "#1e293b",
    accent: "#94a3b8",
    glow: "",
  },
};

export const RankShieldIcon: React.FC<RankShieldIconProps> = ({
  tierKey,
  size = 24,
  className = "",
}) => {
  const pal = TIER_PALETTE[tierKey] || TIER_PALETTE.unsynced;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M16 2.5L27 6.8V14.6C27 21.4 22.3 26.8 16 29.5C9.7 26.8 5 21.4 5 14.6V6.8L16 2.5Z"
        fill={pal.inner}
        stroke={pal.outer}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path
        d="M16 6.2L22.8 9V14.4C22.8 18.8 19.8 22.5 16 24.6C12.2 22.5 9.2 18.8 9.2 14.4V9L16 6.2Z"
        fill={pal.outer}
        fillOpacity="0.22"
      />
      {/* Stylized Free Fire wing/crest center mark */}
      <path
        d="M16 8.5L18.4 13.1L23 12.2L19.4 16.5L20.8 20.6L16 18.2L11.2 20.6L12.6 16.5L9 12.2L13.6 13.1L16 8.5Z"
        fill={pal.accent}
      />
    </svg>
  );
};

interface GuildRosterPreviewProps {
  bots: NormalizedBotTelemetry[];
  guildId: string;
  isRunning: boolean;
}

export const GuildRosterPreview: React.FC<GuildRosterPreviewProps> = ({
  bots,
  guildId,
  isRunning,
}) => {
  const sorted = [...bots].sort(
    (a, b) =>
      b.rank_score - a.rank_score ||
      b.gained_exp - a.gained_exp ||
      b.level - a.level
  );

  return (
    <div
      aria-label="গিল্ড মেম্বার স্টাইল র‍্যাঙ্ক ও লেভেল প্রিভিউ"
      className="bg-slate-950/95 border border-amber-500/30 rounded-xl overflow-hidden"
    >
      <div className="px-3.5 py-2.5 bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-amber-300">
          <Shield className="w-4 h-4 text-amber-400" />
          <span>গিল্ড মেম্বার র‍্যাঙ্ক ও গ্লোরি প্রিভিউ (Guild: {guildId || "Unset"})</span>
        </div>
        <span className="text-[11px] text-slate-400">
          BR Rank ব্যাজ + Lv আপগ্রেড + ম্যাচ EXP
        </span>
      </div>

      <div className="divide-y divide-slate-800/80">
        {sorted.map((bot, i) => {
          const isRankedUnlocked = bot.level >= 2;
          return (
            <div
              key={`${bot.uid}_${i}`}
              className="px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-900/70 transition"
            >
              {/* Left: Avatar / Rank Badge + Bot Name + Level */}
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center font-mono text-xs font-bold text-amber-300 shrink-0">
                  #{i + 1}
                </div>
                <RankShieldIcon tierKey={bot.rank_tier_key} size={28} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs sm:text-sm text-white truncate">
                      {bot.nickname}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono text-[10px] font-bold">
                      Lv. {bot.level}
                    </span>
                    {isRankedUnlocked ? (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                        BR-Ranked যোগ্য
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                        Lv.2+ হলে র‍্যাঙ্ক ওপেন
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2">
                    <span>UID: {bot.uid}</span>
                    <span>•</span>
                    <span className="text-slate-300">{bot.rank_tier}</span>
                  </div>
                </div>
              </div>

              {/* Right: Rank Score + Glory/EXP + Status */}
              <div className="flex items-center gap-4 sm:gap-5 shrink-0 font-mono text-xs ml-auto">
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">র‍্যাঙ্ক স্কোর</span>
                  <span className="font-bold text-amber-300">
                    {bot.rank_score > 0 ? bot.rank_score.toLocaleString() : "0 (সিঙ্ক বাকি)"}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">অর্জিত EXP</span>
                  <span className="font-bold text-emerald-400 inline-flex items-center gap-0.5">
                    <TrendingUp className="w-3 h-3" />+{bot.gained_exp.toLocaleString()}
                  </span>
                </div>
                <div className="text-right hidden sm:block min-w-[64px]">
                  <span className="text-[10px] text-slate-400 block">ম্যাচ</span>
                  <span className="font-bold text-slate-200">
                    {bot.matches} {isRunning ? "🟢" : ""}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
