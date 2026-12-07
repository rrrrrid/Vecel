import React from "react";
import { Sliders, Compass, Zap, Trophy } from "lucide-react";
import {
  GAME_PLAYLIST_META,
  GamePlaylistMode,
  GuildWarsConfig,
  GuildWarsEvaluation,
  GuildWarsOverrideMode,
} from "../utils/guildWarsSchedule";

interface GuildWarsStatusCardProps {
  config: GuildWarsConfig;
  schedule: GuildWarsEvaluation;
  isSaving: boolean;
  onQuickPlaylist: (gamePlaylist: GamePlaylistMode) => void;
  onQuickOverride?: (overrideMode: GuildWarsOverrideMode) => void;
  onOpenSettings: () => void;
}

export const GuildWarsStatusCard: React.FC<GuildWarsStatusCardProps> = ({
  config,
  schedule,
  isSaving,
  onQuickPlaylist,
  onOpenSettings,
}) => {
  const isFast = schedule.isFastGloryMode;
  const isRankedOrGw = !isFast && (config.gamePlaylist === "br_ranked" || schedule.isGuildWars);

  return (
    <section
      aria-label="গেম মোড ও র‍্যাঙ্ক কন্ট্রোল"
      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 ${
              isRankedOrGw
                ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                : isFast
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                : "bg-cyan-500/15 border-cyan-500/40 text-cyan-400"
            }`}
          >
            {isRankedOrGw ? (
              <Trophy className="w-4 h-4" />
            ) : isFast ? (
              <Zap className="w-4 h-4" />
            ) : (
              <Compass className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-slate-100">
              <span>অ্যাক্টিভ মোড:</span>
              <span
                className={
                  isRankedOrGw
                    ? "text-amber-300"
                    : isFast
                    ? "text-emerald-300"
                    : "text-cyan-300"
                }
              >
                {schedule.activeModeLabelBn}
              </span>
            </div>
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2">
              <span>{schedule.nextWindowLabelBn}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {schedule.clock.dayMeta.shortBn} {schedule.clock.timeLabel}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>র‍্যাঙ্ক ও অ্যাডভান্সড</span>
        </button>
      </div>

      {/* 5 Strict Single-Click Auto Mode Buttons */}
      <div
        role="group"
        aria-label="ম্যাচ মোড নির্বাচন"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2"
      >
        {GAME_PLAYLIST_META.map((opt) => {
          const active =
            config.gamePlaylist === opt.key ||
            (config.gamePlaylist === "br_squad" && opt.key === "br_ranked");
          return (
            <button
              key={opt.key}
              type="button"
              disabled={isSaving}
              aria-pressed={active}
              onClick={() => onQuickPlaylist(opt.key)}
              className={`px-3 py-2 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 ${
                active
                  ? opt.key === "br_ranked"
                    ? "bg-amber-500 text-black border-amber-400 font-bold"
                    : opt.key === "br_normal"
                    ? "bg-cyan-500 text-black border-cyan-400 font-bold"
                    : "bg-emerald-500 text-black border-emerald-400 font-bold"
                  : "bg-slate-950/80 border-slate-800 text-slate-200 hover:border-slate-600"
              }`}
            >
              <div className="text-xs font-bold whitespace-nowrap truncate">
                {opt.shortLabelBn}
              </div>
              <div
                className={`text-[11px] truncate ${
                  active ? "text-slate-900 font-medium" : "text-slate-400"
                }`}
              >
                {opt.badgeText}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
