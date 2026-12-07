import React, { useState } from "react";
import {
  ShieldCheck,
  Network,
  Gauge,
  Plus,
  Trash2,
  Power,
  RotateCcw,
  Save,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  ClusterProfile,
  ClusterSafetyConfig,
  ProxyEntry,
  applyClusterPreset,
  validateProxyUrl,
  maskProxyUrl,
  estimateClusterOutput,
} from "../utils/clusterConfig";

interface ClusterSafetyPanelProps {
  config: ClusterSafetyConfig;
  proxies: ProxyEntry[];
  botCount: number;
  quarantinedCount: number;
  isSaving: boolean;
  onSaveCluster: (
    nextCluster: ClusterSafetyConfig,
    nextProxies: ProxyEntry[]
  ) => Promise<void>;
  onResetQuarantine: () => Promise<void>;
  onOpenVpsGuide: () => void;
}

const PROFILE_META: Array<{
  id: ClusterProfile;
  titleBn: string;
  subtitleBn: string;
  accent: string;
}> = [
  {
    id: "ultra_safe",
    titleBn: "Ultra Safe (সর্বোচ্চ সুরক্ষা)",
    subtitleBn: "২৫–৪৫ সে. বিরতি • প্রতি ৫ ম্যাচে লম্বা রেস্ট • মেইন গিল্ডের জন্য সেরা",
    accent: "emerald",
  },
  {
    id: "balanced",
    titleBn: "Balanced (ব্যালেন্সড ২৪/৭)",
    subtitleBn: "১৬–২৮ সে. বিরতি • প্রতি ৭ ম্যাচে রেস্ট • ৪+ স্কোয়াড ও প্রক্সির জন্য সেরা",
    accent: "amber",
  },
  {
    id: "high_yield",
    titleBn: "High Yield (হাই-স্পিড গ্লোরি)",
    subtitleBn: "১০–১৮ সে. বিরতি • প্রতি ১০ ম্যাচে রেস্ট • আলাদা প্রক্সি পুল থাকলে ব্যবহার করুন",
    accent: "rose",
  },
];

export const ClusterSafetyPanel: React.FC<ClusterSafetyPanelProps> = ({
  config,
  proxies,
  botCount,
  quarantinedCount,
  isSaving,
  onSaveCluster,
  onResetQuarantine,
  onOpenVpsGuide,
}) => {
  const [draftConfig, setDraftConfig] = useState<ClusterSafetyConfig>(config);
  const [draftProxies, setDraftProxies] = useState<ProxyEntry[]>(proxies);

  // Sync draft when server reloads externally if user hasn't modified yet
  React.useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  React.useEffect(() => {
    setDraftProxies(proxies);
  }, [proxies]);

  const [proxyUrlInput, setProxyUrlInput] = useState("");
  const [proxyLabelInput, setProxyLabelInput] = useState("");
  const [proxyRegionInput, setProxyRegionInput] = useState("BD");
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const enabledCount = draftProxies.filter((p) => p.enabled).length;
  const estimate = estimateClusterOutput(
    botCount,
    enabledCount,
    draftConfig.profile
  );

  const handleSelectProfile = (profile: ClusterProfile) => {
    setDraftConfig((prev) => applyClusterPreset(profile, prev));
  };

  const handleAddProxy = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateProxyUrl(proxyUrlInput);
    if (!check.valid || !check.normalized) {
      setProxyError(check.error || "প্রক্সি URL সঠিক নয়।");
      return;
    }
    if (draftProxies.some((p) => p.url === check.normalized)) {
      setProxyError("এই প্রক্সিটি আগে থেকেই তালিকায় যুক্ত আছে।");
      return;
    }

    const nextProxy: ProxyEntry = {
      id: `px_${Date.now()}`,
      url: check.normalized,
      label: proxyLabelInput.trim() || `Squad-IP-${draftProxies.length + 1}`,
      region: (proxyRegionInput || "BD").toUpperCase().trim(),
      enabled: true,
    };

    const nextList = [...draftProxies, nextProxy];
    setDraftProxies(nextList);
    setProxyUrlInput("");
    setProxyLabelInput("");
    setProxyError(null);
    onSaveCluster(draftConfig, nextList);
  };

  const handleToggleProxy = (id: string) => {
    const nextList = draftProxies.map((p) =>
      p.id === id ? { ...p, enabled: !p.enabled } : p
    );
    setDraftProxies(nextList);
    onSaveCluster(draftConfig, nextList);
  };

  const handleDeleteProxy = (id: string) => {
    const nextList = draftProxies.filter((p) => p.id !== id);
    setDraftProxies(nextList);
    onSaveCluster(draftConfig, nextList);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveCluster(draftConfig, draftProxies);
  };

  return (
    <div className="space-y-5">
      {/* Capacity & Protection Summary Strip */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-100">
                হাই-পাওয়ার ক্লাস্টার সেফটি ও প্রক্সি ইঞ্জিন
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                বড় গিল্ডগুলোর মতো প্রতি স্কোয়াডে আলাদা IP (Proxy), অটো-কোয়ারেন্টাইন ও ডিউটি রেস্ট সাইকেল নিয়ন্ত্রণ করুন।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenVpsGuide}
            className="px-3.5 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-bold transition cursor-pointer shrink-0"
          >
            ২৪/৭ Linux VPS সেটআপ গাইড দেখুন →
          </button>
        </div>

        {/* 4 Key Operational Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5">
            <span className="text-slate-400 block">মোট বট ও স্কোয়াড</span>
            <span className="font-mono font-black text-lg text-cyan-400 mt-1 block">
              {estimate.botCount} বট / {estimate.squadCount} স্কোয়াড
            </span>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5">
            <span className="text-slate-400 block">সক্রিয় প্রক্সি পুল</span>
            <span
              className={`font-mono font-black text-lg mt-1 block ${
                estimate.ipIsolationLevel === "isolated"
                  ? "text-emerald-400"
                  : estimate.enabledProxies > 0
                  ? "text-amber-400"
                  : "text-slate-300"
              }`}
            >
              {estimate.enabledProxies} টি প্রক্সি IP
            </span>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5">
            <span className="text-slate-400 block">প্রতি IP-তে বট অনুপাত</span>
            <span className="font-mono font-black text-lg text-amber-300 mt-1 block">
              {estimate.botCount === 0
                ? "0 বট"
                : `${estimate.botsPerIp} বট / IP`}
            </span>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5">
            <span className="text-slate-400 block">দৈনিক আনুমানিক BR গ্লোরি (২৪/৭ VPS)</span>
            <span className="font-mono font-black text-lg text-emerald-400 mt-1 block">
              {estimate.botCount === 0
                ? "—"
                : `${(estimate.estimatedDailyGloryMin / 1000).toFixed(0)}k – ${(
                    estimate.estimatedDailyGloryMax / 1000
                  ).toFixed(0)}k+`}
            </span>
          </div>
        </div>

        {/* Honest Safety Diagnosis & VPS Sizing */}
        <div
          className={`rounded-xl p-3.5 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            estimate.ipIsolationLevel === "single_ip" && estimate.botCount > 4
              ? "bg-amber-950/35 border-amber-500/40 text-amber-200"
              : "bg-emerald-950/25 border-emerald-500/30 text-emerald-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {estimate.ipIsolationLevel === "single_ip" && estimate.botCount > 4 ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className="font-bold">{estimate.safetyScoreLabelBn}</div>
              <div className="text-[11px] text-slate-300">
                প্রস্তাবিত Linux VPS: <strong className="text-white">{estimate.recommendedVpsTierBn}</strong> • ১টি সুস্থ গিল্ডের জন্য সাধারণত ১৬–৩২টি বট + প্রতি ১–২ স্কোয়াডে ১টি রেসিডেন্সিয়াল প্রক্সি সবচেয়ে ভালো ফল দেয়।
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] text-slate-300">
              কোয়ারেন্টাইন: <strong>{quarantinedCount}</strong>
            </span>
            <button
              type="button"
              onClick={onResetQuarantine}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>রিসেট</span>
            </button>
          </div>
        </div>
      </div>

      {/* Section 1: Cluster Pacing & Duty Cycle Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
          <Gauge className="w-5 h-5 text-amber-400" />
          <div>
            <h3 className="font-bold text-sm text-slate-100">
              ১. অ্যান্টি-ব্যান ডিউটি প্রোফাইল ও ম্যাচ পেসিং
            </h3>
            <p className="text-[11px] text-slate-400">
              সার্ভার কত দ্রুত ম্যাচ চালাবে এবং ব্যর্থ/ব্যান হওয়া আইডি কত দ্রুত আলাদা করবে তা ঠিক করুন।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PROFILE_META.map((p) => {
            const active = draftConfig.profile === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectProfile(p.id)}
                className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
                  active
                    ? "bg-amber-500/15 border-amber-500/60 text-white"
                    : "bg-slate-950/70 border-slate-800 hover:border-slate-700 text-slate-300"
                }`}
              >
                <div className="font-bold text-xs flex items-center justify-between gap-2">
                  <span>{p.titleBn}</span>
                  {active && (
                    <span className="text-[10px] font-mono text-amber-400">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                  {p.subtitleBn}
                </p>
              </button>
            );
          })}
        </div>

        {/* Fine-Tuning Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs pt-1">
          <div>
            <label
              htmlFor="cluster-cooldown-min"
              className="block text-slate-300 font-medium mb-1"
            >
              ম্যাচ শেষে মিনিমাম বিরতি (সেকেন্ড)
            </label>
            <input
              id="cluster-cooldown-min"
              type="number"
              min={5}
              max={120}
              value={draftConfig.cooldownMinSec}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  cooldownMinSec: Number(e.target.value) || 10,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="cluster-cooldown-max"
              className="block text-slate-300 font-medium mb-1"
            >
              ম্যাচ শেষে ম্যাক্সিমাম বিরতি (সেকেন্ড)
            </label>
            <input
              id="cluster-cooldown-max"
              type="number"
              min={5}
              max={180}
              value={draftConfig.cooldownMaxSec}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  cooldownMaxSec: Number(e.target.value) || 20,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="cluster-sessions-rest"
              className="block text-slate-300 font-medium mb-1"
            >
              কয়টি ম্যাচ পরপর লম্বা রেস্ট নেবে
            </label>
            <input
              id="cluster-sessions-rest"
              type="number"
              min={2}
              max={30}
              value={draftConfig.sessionsBeforeRest}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  sessionsBeforeRest: Number(e.target.value) || 5,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="cluster-stagger"
              className="block text-slate-300 font-medium mb-1"
            >
              স্কোয়াড স্ট্যাগার গ্যাপ (সেকেন্ড)
            </label>
            <input
              id="cluster-stagger"
              type="number"
              step="0.5"
              min={0.5}
              max={20}
              value={draftConfig.squadStaggerSec}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  squadStaggerSec: Number(e.target.value) || 2.5,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="cluster-fail-limit"
              className="block text-slate-300 font-medium mb-1"
            >
              কয়বার ফেইল হলে কোয়ারেন্টাইন (ব্যান গার্ড)
            </label>
            <input
              id="cluster-fail-limit"
              type="number"
              min={2}
              max={15}
              value={draftConfig.consecFailQuarantine}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  consecFailQuarantine: Number(e.target.value) || 3,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="cluster-proxy-mode"
              className="block text-slate-300 font-medium mb-1"
            >
              প্রক্সি অ্যাসাইনমেন্ট মোড
            </label>
            <select
              id="cluster-proxy-mode"
              value={draftConfig.proxyRotationMode}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  proxyRotationMode: e.target.value as any,
                }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
            >
              <option value="per_squad">প্রতি স্কোয়াড আলাদা IP (Recommended)</option>
              <option value="per_account">প্রতি বট আলাদা IP</option>
              <option value="round_robin">রাউন্ড-রবিন (সব প্রক্সি ঘুরিয়ে)</option>
            </select>
          </div>
        </div>

        {/* Auto-Replace Quarantined Bot Toggle */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-bold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <span>অটো-রিপ্লেস কোয়ারেন্টাইন বট (Auto-Replace Bad/Banned ID)</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
              চালু থাকলে কোনো বট পরপর লগইন/ব্যান এররে কোয়ারেন্টাইনে গেলে সিস্টেম নিরাপদ কুলডাউন (২ মিনিট গ্যাপ) মেনে ১টি নতুন BD গেস্ট আইডি তৈরি করে নেবে। (নোট: ব্যান হওয়া আইডি আগেই যে গ্লোরি দিয়েছে তা গিল্ডে থেকে যায়)।
            </p>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none">
            <input
              type="checkbox"
              checked={draftConfig.autoReplaceBanned}
              onChange={(e) =>
                setDraftConfig((prev) => ({
                  ...prev,
                  autoReplaceBanned: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-amber-500 rounded"
            />
            <span className="font-bold text-slate-200">
              {draftConfig.autoReplaceBanned ? "চালু (ON)" : "বন্ধ (OFF)"}
            </span>
          </label>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 text-black font-extrabold text-xs rounded-xl shadow-lg flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? "সেভ হচ্ছে..." : "ক্লাস্টার সেটিংস সেভ করুন"}</span>
          </button>
        </div>
      </form>

      {/* Section 2: Proxy Pool Manager */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
          <Network className="w-5 h-5 text-cyan-400" />
          <div>
            <h3 className="font-bold text-sm text-slate-100">
              ২. প্রক্সি IP পুল ম্যানেজার (HTTP / HTTPS / SOCKS5)
            </h3>
            <p className="text-[11px] text-slate-400">
              ৪টি বট (১ স্কোয়াড) এর বেশি চালালে প্রতিটি স্কোয়াডের জন্য আলাদা রেসিডেন্সিয়াল/ISP প্রক্সি যোগ করুন — এতে ব্যান ঝুঁকি অনেক কমে যায়।
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAddProxy}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs"
        >
          <div className="md:col-span-6">
            <label htmlFor="proxy-url-input" className="sr-only">
              Proxy URL
            </label>
            <input
              id="proxy-url-input"
              type="text"
              value={proxyUrlInput}
              onChange={(e) => {
                setProxyUrlInput(e.target.value);
                if (proxyError) setProxyError(null);
              }}
              placeholder="http://user:pass@ip:port বা socks5://ip:1080"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100 font-mono"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="proxy-label-input" className="sr-only">
              Proxy Label
            </label>
            <input
              id="proxy-label-input"
              type="text"
              value={proxyLabelInput}
              onChange={(e) => setProxyLabelInput(e.target.value)}
              placeholder="নাম (যেমন: BD-ISP-1)"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100"
            />
          </div>

          <div className="md:col-span-1">
            <label htmlFor="proxy-region-input" className="sr-only">
              Proxy Region
            </label>
            <input
              id="proxy-region-input"
              type="text"
              value={proxyRegionInput}
              onChange={(e) => setProxyRegionInput(e.target.value)}
              placeholder="BD"
              maxLength={6}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100 font-mono uppercase text-center"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full h-full px-3 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>প্রক্সি যোগ</span>
            </button>
          </div>
        </form>

        {proxyError && (
          <div className="bg-rose-950/50 border border-rose-500/40 text-rose-300 rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{proxyError}</span>
          </div>
        )}

        {draftProxies.length === 0 ? (
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-400 space-y-1">
            <p className="font-semibold text-slate-300">
              এখনো কোনো প্রক্সি যুক্ত করা হয়নি (সকল বট সার্ভারের ডাইরেক্ট IP ব্যবহার করছে)
            </p>
            <p>
              ১–৪টি বটের জন্য ডাইরেক্ট VPS IP ঠিক আছে। ৮+ বট ২৪/৭ চালাতে উপরে প্রক্সি যোগ করুন।
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {draftProxies.map((px) => {
              const revealed = Boolean(revealedIds[px.id]);
              return (
                <div
                  key={px.id}
                  className="bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          px.enabled ? "bg-emerald-400" : "bg-slate-500"
                        }`}
                      />
                      <span className="font-bold text-slate-100">{px.label}</span>
                      <span className="text-[10px] font-mono text-cyan-400">
                        {px.region}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
                      {revealed ? px.url : maskProxyUrl(px.url)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({
                          ...prev,
                          [px.id]: !prev[px.id],
                        }))
                      }
                      className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer"
                      title={revealed ? "পাসওয়ার্ড লুকান" : "পুরো URL দেখুন"}
                    >
                      {revealed ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleProxy(px.id)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1 border cursor-pointer ${
                        px.enabled
                          ? "bg-emerald-950/60 text-emerald-300 border-emerald-700/50"
                          : "bg-slate-900 text-slate-400 border-slate-700"
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      <span>{px.enabled ? "চালু" : "বন্ধ"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteProxy(px.id)}
                      className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/40 cursor-pointer"
                      title="প্রক্সি ডিলিট করুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
