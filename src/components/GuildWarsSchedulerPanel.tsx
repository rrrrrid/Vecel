import React from "react";
import {
  Calendar,
  RotateCcw,
  Save,
  Swords,
  Trophy,
  Zap,
} from "lucide-react";
import {
  DEFAULT_GUILD_WARS_CONFIG,
  DEFAULT_GUILD_WARS_DAYS,
  evaluateGuildWarsSchedule,
  GAME_PLAYLIST_META,
  GamePlaylistMode,
  GuildWarsConfig,
  GuildWarsOverrideMode,
  WEEKDAY_META,
} from "../utils/guildWarsSchedule";

interface GuildWarsSchedulerPanelProps {
  config: GuildWarsConfig;
  isSaving: boolean;
  eligibleRankedCount?: number;
  totalBotCount?: number;
  onChange: (next: GuildWarsConfig) => void;
  onSave: (cfgToSave: GuildWarsConfig) => Promise<void>;
}

export const GuildWarsSchedulerPanel: React.FC<GuildWarsSchedulerPanelProps> = ({
  config,
  isSaving,
  eligibleRankedCount = 0,
  totalBotCount = 0,
  onChange,
  onSave,
}) => {
  const preview = evaluateGuildWarsSchedule(config);
  const selectedDays = new Set(config.days);

  const toggleDay = (dayIdx: number) => {
    const nextDays = selectedDays.has(dayIdx)
      ? config.days.filter((d) => d !== dayIdx)
      : [...config.days, dayIdx].sort((a, b) => a - b);
    onChange({ ...config, days: nextDays });
  };

  const resetToDefaultThreeDays = () => {
    onChange({
      ...DEFAULT_GUILD_WARS_CONFIG,
      days: [...DEFAULT_GUILD_WARS_DAYS],
    });
  };

  const applyClassicBrPreset = () => {
    onChange({
      ...config,
      gwLobbyCode: 123,
      gwStartCode: 410,
      gwModeId: 1,
      gwMapId: 1,
      gwCustomStartHex: "",
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(config);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 text-xs">
      {/* Header Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-400 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-base text-slate-100">
              র‍্যাঙ্ক ও গেম মোড সেটআপ
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              অ্যাক্টিভ: <strong className="text-amber-300">{preview.activeModeLabelBn}</strong>
              <span aria-hidden="true"> · </span>
              <span>{preview.nextWindowLabelBn}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetToDefaultThreeDays}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span>ডিফল্ট</span>
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs rounded-xl cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? "সেভ হচ্ছে..." : "সেভ করুন"}</span>
          </button>
        </div>
      </div>

      {/* Section 1: Strict Game Mode Selector */}
      <section
        aria-label="ম্যাচ মোড লক"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2">
            <Zap className="w-4 h-4 text-emerald-400" />
            <span>ম্যাচ মোড নির্বাচন (Strict Mode Lock)</span>
          </h3>
          <span className="text-[11px] text-slate-400">
            যেকোনো ১টি সিলেক্ট করুন
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {GAME_PLAYLIST_META.map((item) => {
            const selected =
              config.gamePlaylist === item.key ||
              (config.gamePlaylist === "br_squad" && item.key === "br_ranked");
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  onChange({
                    ...config,
                    gamePlaylist: item.key as GamePlaylistMode,
                  })
                }
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
                  selected
                    ? item.key === "br_ranked"
                      ? "bg-amber-950/35 border-amber-500 text-white"
                      : "bg-emerald-950/35 border-emerald-500 text-white"
                    : "bg-slate-950/80 border-slate-800 hover:border-slate-600 text-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-100">
                    {item.labelBn}
                  </span>
                  <span
                    className={`text-[11px] font-mono font-semibold shrink-0 ${
                      selected ? "text-amber-300" : "text-slate-400"
                    }`}
                  >
                    {item.badgeText}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {item.descriptionBn}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Dedicated Always-Visible BR Ranked & Advanced Packet Setup */}
      <section
        aria-label="BR Ranked এবং অ্যাডভান্সড কোড"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              <span>BR Ranked ও কাস্টম রুম কোড (Advanced)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              BR Ranked ডিফল্টেই অটো চলে। কাস্টম সার্ভার কোড লাগলে বটকে র‍্যাঙ্কড গ্রুপে ইনভাইট করে টার্মিনালের <span className="font-mono text-emerald-400">[CAPTURE-0500]</span> / <span className="font-mono text-emerald-400">[CAPTURE-0300]</span> কোড দিন।
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono tabular-nums text-slate-300">
              Lv.2+ রেডি:{" "}
              <strong className={eligibleRankedCount > 0 ? "text-emerald-400" : "text-amber-400"}>
                {eligibleRankedCount}/{totalBotCount}
              </strong>
            </span>
            <button
              type="button"
              onClick={applyClassicBrPreset}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
            >
              Classic (123/410)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="gw-lobby-code"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              Lobby Code (0500)
            </label>
            <input
              id="gw-lobby-code"
              type="number"
              min={1}
              value={config.gwLobbyCode}
              onChange={(e) =>
                onChange({
                  ...config,
                  gwLobbyCode: Math.max(1, Number(e.target.value) || 123),
                })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="gw-start-code"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              Start Code (0515)
            </label>
            <input
              id="gw-start-code"
              type="number"
              min={1}
              value={config.gwStartCode}
              onChange={(e) =>
                onChange({
                  ...config,
                  gwStartCode: Math.max(1, Number(e.target.value) || 410),
                })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="gw-mode-id"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              Mode ID (0300)
            </label>
            <input
              id="gw-mode-id"
              type="number"
              min={1}
              value={config.gwModeId}
              onChange={(e) =>
                onChange({
                  ...config,
                  gwModeId: Math.max(1, Number(e.target.value) || 1),
                })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="gw-map-id"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              Map ID (0300)
            </label>
            <input
              id="gw-map-id"
              type="number"
              min={1}
              value={config.gwMapId}
              onChange={(e) =>
                onChange({
                  ...config,
                  gwMapId: Math.max(1, Number(e.target.value) || 1),
                })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="gw-custom-hex"
            className="block text-[11px] font-semibold text-slate-300 mb-1"
          >
            Custom Start Hex (ঐচ্ছিক ০৫১৫ পেলোড)
          </label>
          <input
            id="gw-custom-hex"
            type="text"
            placeholder="যেমন: 08091000... (খালি রাখলে উপরের কোড ব্যবহার হবে)"
            value={config.gwCustomStartHex}
            onChange={(e) =>
              onChange({ ...config, gwCustomStartHex: e.target.value })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
          />
        </div>
      </section>

      {/* Section 3: Compact Weekly Guild Wars Schedule & Options */}
      <section
        aria-label="সাপ্তাহিক Guild Wars শিডিউল"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-400" />
            <span>Guild Wars শিডিউল ({config.days.length} দিন)</span>
          </h3>

          <div className="flex flex-wrap items-center gap-4">
            <label
              htmlFor="gw-enabled-toggle"
              className="inline-flex items-center gap-2 cursor-pointer text-slate-200 font-semibold"
            >
              <input
                id="gw-enabled-toggle"
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => onChange({ ...config, enabled: e.target.checked })}
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
              />
              <span>অটো-শিডিউল</span>
            </label>

            <label
              htmlFor="gw-autojoin-toggle"
              className="inline-flex items-center gap-2 cursor-pointer text-slate-200 font-semibold"
            >
              <input
                id="gw-autojoin-toggle"
                type="checkbox"
                checked={config.autoJoinGuild}
                onChange={(e) =>
                  onChange({ ...config, autoJoinGuild: e.target.checked })
                }
                className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
              />
              <span>গিল্ড অটো-জয়েন</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {WEEKDAY_META.map((day) => {
            const active = selectedDays.has(day.index);
            return (
              <button
                key={day.index}
                type="button"
                aria-pressed={active}
                onClick={() => toggleDay(day.index)}
                className={`py-2 px-2 rounded-xl border font-bold text-center transition cursor-pointer ${
                  active
                    ? "bg-amber-500 text-black border-amber-400"
                    : "bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500"
                }`}
              >
                <div className="text-xs">{day.shortBn}</div>
                <div
                  className={`text-[10px] font-medium ${
                    active ? "text-slate-900" : "text-slate-400"
                  }`}
                >
                  {active ? "GW" : "BR"}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="gw-start-time"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              শুরুর সময় (BDT)
            </label>
            <input
              id="gw-start-time"
              type="time"
              value={config.startTime}
              onChange={(e) =>
                onChange({ ...config, startTime: e.target.value || "00:00" })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="gw-end-time"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              শেষের সময় (BDT)
            </label>
            <input
              id="gw-end-time"
              type="time"
              value={config.endTime}
              onChange={(e) =>
                onChange({ ...config, endTime: e.target.value || "23:59" })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="gw-override-mode"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              ওভাররাইড
            </label>
            <select
              id="gw-override-mode"
              value={config.overrideMode}
              onChange={(e) =>
                onChange({
                  ...config,
                  overrideMode: e.target.value as GuildWarsOverrideMode,
                })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
            >
              <option value="auto">Auto (শিডিউল)</option>
              <option value="guild_wars">Force Ranked / GW</option>
              <option value="normal">Force Normal BR</option>
            </select>
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isSaving}
          className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs rounded-xl shadow cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? "সেভ হচ্ছে..." : "সব সেটিংস সেভ করুন"}</span>
        </button>
      </div>
    </form>
  );
};
