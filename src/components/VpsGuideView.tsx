import React from "react";
import {
  Server,
  Terminal,
  Copy,
  Download,
  ShieldCheck,
  CheckCircle2,
  Smartphone,
  AlertTriangle,
  Layers,
  Calendar,
  Globe,
} from "lucide-react";
import { buildApiUrl } from "../utils/api";

interface VpsGuideViewProps {
  onBack: () => void;
  onCopy: (text: string, label: string) => void;
  onOpenCluster: () => void;
}

const STEP1_SSH = `ssh root@YOUR_VPS_IP
apt update && apt upgrade -y
apt install -y git unzip curl`;

const STEP2_INSTALL = `# প্রজেক্ট ফোল্ডারে ঢুকে ১-কমান্ডে অটো ইনস্টলার চালান:
chmod +x bot_engine/setup_vps.sh
./bot_engine/setup_vps.sh`;

const STEP3_PM2 = `# ২৪/৭ অটোমেটিক রিস্টার্টসহ চালু করতে:
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup

# ফায়ারওয়াল পোর্ট ৩০০০ ওপেন করুন (যদি UFW চালু থাকে):
sudo ufw allow 3000/tcp
sudo ufw allow 22/tcp`;

const STEP4_MANAGE = `# লাইভ লগ দেখতে:
pm2 logs ff-glory-suite

# সার্ভার রিস্টার্ট বা স্টপ করতে:
pm2 restart ff-glory-suite
pm2 stop ff-glory-suite`;

const TERMUX_CMD = `pkg update && pkg upgrade -y
pkg install python git -y
pip install httpx[socks] aiohttp aiohttp-socks google-play-scraper pycryptodome protobuf-decoder protobuf requests
python app.py`;

export const VpsGuideView: React.FC<VpsGuideViewProps> = ({
  onBack,
  onCopy,
  onOpenCluster,
}) => {
  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="text-xs text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
        >
          <span>← ড্যাশবোর্ডে ফিরে যান (Back to Menu)</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildApiUrl("/api/download_full_app")}
            download="FF_GUILD_BOT_RENDER_READY.zip"
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Full Repo ZIP (Render + GitHub)</span>
          </a>
          <a
            href={buildApiUrl("/api/vps/setup_script")}
            download="setup_vps.sh"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>setup_vps.sh ডাউনলোড</span>
          </a>
          <a
            href={buildApiUrl("/api/download_project")}
            download="FF_GUILD_BOT_SUITE.zip"
            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>শুধু bot_engine ZIP</span>
          </a>
        </div>
      </div>

      {/* Vercel.app + Backend API Split Deployment Guide */}
      <div className="bg-gradient-to-br from-emerald-950/40 via-slate-900 to-slate-950 border border-emerald-500/40 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-500/20 pb-3.5">
          <div className="flex items-start gap-2.5 flex-1 min-w-[260px]">
            <Globe className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-bold text-base sm:text-lg text-emerald-200">
                Vercel.app (Frontend) + API (Render / VPS) সেটআপ গাইড
              </h2>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Vercel Serverless-এ স্থায়ী Python ব্যাকগ্রাউন্ড প্রসেস, লোকাল ফাইল এবং লাইভ SSE লগ চলে না — তাই প্রজেক্টে <code className="text-emerald-300">vercel.json</code>, <code className="text-emerald-300">VITE_API_BASE_URL</code> ও ব্যাকএন্ডে CORS সাপোর্ট যুক্ত করা হয়েছে।
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold shrink-0">
            Vercel Ready
          </span>
        </div>

        <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-200 leading-relaxed">
          <li>
            <strong>ধাপ ১ — Backend API হোস্ট করুন (Render / VPS / Railway):</strong> নিচের <code className="text-indigo-300">Dockerfile</code> বা <code className="text-indigo-300">render.yaml</code> ব্যবহার করে ব্যাকএন্ড সার্ভার চালু করুন (যেমন: <code className="text-cyan-300">https://your-api.onrender.com</code>)।
          </li>
          <li>
            <strong>ধাপ ২ — Vercel-এ Frontend ডিপ্লয় করুন:</strong> Vercel Dashboard-এ GitHub রিপো Import করুন (<code className="text-emerald-300">vercel.json</code> আগে থেকেই Vite SPA + <code className="text-emerald-300">dist</code> সেট করা আছে)।
          </li>
          <li>
            <strong>ধাপ ৩ — Environment Variable যোগ করুন:</strong> Vercel Project Settings &rarr; Environment Variables-এ <code className="text-amber-300">VITE_API_BASE_URL</code> = আপনার ব্যাকএন্ড URL (যেমন <code className="text-cyan-300">https://your-api.onrender.com</code>) দিয়ে Redeploy করুন।
          </li>
          <li>
            <strong>দ্রুত লিংক করার বিকল্প:</strong> চাইলে সরাসরি <code className="text-cyan-300">https://your-app.vercel.app/?api=https://your-api.onrender.com</code> ওপেন করলেও ব্রাউজার অটো ব্যাকএন্ড API-এর সাথে কানেক্ট হয়ে যাবে।
          </li>
        </ol>
      </div>

      {/* Render.com Docker Deploy & Fix Guide */}
      <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900 to-slate-950 border border-indigo-500/40 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-indigo-500/20 pb-3.5">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-indigo-200">
              Render.com ডকার ডিপ্লয় ও &ldquo;open Dockerfile: no such file&rdquo; ফিক্স গাইড
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Render-এ <code className="text-rose-300">open Dockerfile: no such file or directory</code> এরর আসার কারণ হলো আপনার GitHub রিপো (<code className="text-amber-300">darus123/free-fire-bot</code>)-তে রুট ফোল্ডারে <code className="text-emerald-300">Dockerfile</code> ছিল না (অথবা শুধু <code className="text-slate-200">bot_engine</code> আপলোড হয়েছিল)।
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold shrink-0">
            Free Tier Ready
          </span>
        </div>

        <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-200 leading-relaxed">
          <li>
            ওপরের <strong className="text-indigo-300">Full Repo ZIP (Render + GitHub)</strong> বাটন থেকে জিপটি ডাউনলোড করুন (এতে রুট ফোল্ডারে <code className="text-emerald-300">Dockerfile</code>, <code className="text-emerald-300">render.yaml</code>, <code className="text-emerald-300">package.json</code>, <code className="text-emerald-300">server.ts</code>, <code className="text-emerald-300">src/</code> ও <code className="text-emerald-300">bot_engine/</code> সব আছে)।
          </li>
          <li>
            জিপটি আনজিপ করে আপনার GitHub রিপো (<code className="text-amber-300">darus123/free-fire-bot</code>)-এর <code className="text-cyan-300">main</code> ব্রাঞ্চে পুশ/আপলোড করুন যাতে <code className="text-emerald-300">Dockerfile</code> একদম রিপোর বাইরে (root-এ) থাকে।
          </li>
          <li>
            Render Dashboard-এ Web Service সেটিংস রাখুন: <strong>Language: Docker</strong> • <strong>Branch: main</strong> • <strong>Root Directory: (খালি রাখুন)</strong> • <strong>Dockerfile Path: ./Dockerfile</strong> • <strong>Health Check Path: /api/health</strong>।
          </li>
          <li>
            নোট: Free Tier প্রতি ১৫ মিনিট ইনঅ্যাক্টিভ থাকলে ঘুমিয়ে যায় — ২৪/৭ বিরতিহীন বট ও রিডিস্ক ডেটার জন্য Paid Starter প্ল্যান বা নিচের Linux VPS (PM2) ব্যবহার করা সবচেয়ে ভালো।
          </li>
        </ol>
      </div>

      {/* Hero Explanation: How Top Glory Servers Scale Safely */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex items-start gap-3 border-b border-slate-800 pb-4">
          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-bold text-lg text-slate-100">
              A-to-Z Linux VPS ও ২৪/৭ হাই-গ্লোরি ক্লাস্টার গাইড
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              বড় গ্লোরি সার্ভারে (দিনে ১ লাখ – ১.৫ লাখ+ পয়েন্ট) কোনো ম্যাজিক হ্যাক থাকে না — তারা ৪টি বাস্তব আর্কিটেকচার নিয়ম মেনে Linux VPS-এ বট চালায়। এই অ্যাপে সেই সব সিস্টেমই এখন বিল্ট-ইন করা আছে।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-1">
            <div className="font-bold text-emerald-400 flex items-center gap-1.5">
              <Layers className="w-4 h-4" />
              <span>১. মাল্টি-স্কোয়াড স্কেলিং (১৬–৩২+ বট)</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              ১টি স্কোয়াড (৪ বট) দিয়ে ২৪ ঘণ্টায় সর্বোচ্চ ~৮k–১২k গ্লোরি ওঠে। দিনে ১ লাখ+ পয়েন্টের জন্য ৪–৮টি পূর্ণ স্কোয়াড (১৬–৩২ বট) ২৪ ঘণ্টা Linux VPS-এ চালাতে হয়।
            </p>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-1">
            <div className="font-bold text-cyan-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>২. প্রতি স্কোয়াডে আলাদা Proxy IP</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              একই VPS IP দিয়ে ১৬–২০টি বট লগইন করলে Garena Protection Bypass / IP Flag হয়। Cluster ট্যাব থেকে প্রতিটি স্কোয়াডের জন্য আলাদা Residential/ISP প্রক্সি বসান।
            </p>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-1">
            <div className="font-bold text-amber-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>৩. অটো-কোয়ারেন্টাইন ও রিজার্ভ বট</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              কোনো বট সাসপেন্ড বা বারবার ফেইল করলে তা অনবরত লগইন ট্রাই করে IP নষ্ট করবে না — কোয়ারেন্টাইন গার্ড সেটিকে থামিয়ে দেবে এবং চাইলে অটো নতুন বট রিপ্লেস করবে।
            </p>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-1">
            <div className="font-bold text-purple-400 flex items-center gap-1.5">
              <Calendar className="w-4 h-4" />
              <span>৪. বুধ / শুক্র / শনি অটো Guild Wars</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              বাংলাদেশ সময় (Asia/Dhaka) অনুযায়ী বুধ, শুক্র ও শনি বট অটো Guild Wars-এ সুইচ করে, আর বাকি ৪ দিন Normal BR খেলে পয়েন্ট তোলে।
            </p>
          </div>
        </div>
      </div>

      {/* VPS Specs Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-3">
        <h3 className="font-bold text-sm text-slate-100">
          ধাপ ১: কোন Linux VPS নেবেন? (Ubuntu 22.04 LTS বা 24.04 LTS)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3">টার্গেট বট সংখ্যা</th>
                <th className="py-2 pr-3">প্রস্তাবিত VPS স্পেক্স</th>
                <th className="py-2 pr-3">রেসিডেন্সিয়াল প্রক্সি</th>
                <th className="py-2">দৈনিক আনুমানিক BR আউটপুট</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200 font-mono">
              <tr>
                <td className="py-2.5 pr-3">৪ – ১২ বট (১–৩ স্কোয়াড)</td>
                <td className="py-2.5 pr-3">2 vCPU • 2–4 GB RAM</td>
                <td className="py-2.5 pr-3">১–৩ টি প্রক্সি IP</td>
                <td className="py-2.5 text-emerald-400">১০k – ৩৫k গ্লোরি</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3">১৬ – ২৪ বট (৪–৬ স্কোয়াড)</td>
                <td className="py-2.5 pr-3">4 vCPU • 8 GB RAM</td>
                <td className="py-2.5 pr-3">৪–৬ টি প্রক্সি IP</td>
                <td className="py-2.5 text-emerald-400">৪০k – ৭৫k গ্লোরি</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3">২৮ – ৪০+ বট (৭–১০ স্কোয়াড)</td>
                <td className="py-2.5 pr-3">8 vCPU • 16 GB RAM</td>
                <td className="py-2.5 pr-3">৮–১০+ টি প্রক্সি IP</td>
                <td className="py-2.5 text-amber-400">৮০k – ১.৪L+ গ্লোরি</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">
          লোকেশন টিপস: Bangladesh (BD) গিল্ডের জন্য <strong>Singapore (SG)</strong> বা <strong>India (Mumbai)</strong> লোকেশনের Ubuntu VPS নিলে পিং সবচেয়ে কম (৩৫–৫৫ms) থাকে।
        </p>
      </div>

      {/* Step-by-Step Terminal Instructions */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5 text-xs">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <span>ধাপ ২ থেকে ধাপ ৫: Linux VPS-এ A-to-Z ইনস্টলেশন ও ২৪/৭ চালানো</span>
          </h3>
          <button
            type="button"
            onClick={onOpenCluster}
            className="text-cyan-400 hover:underline font-semibold cursor-pointer"
          >
            প্রক্সি ও ক্লাস্টার সেটিংসে যান →
          </button>
        </div>

        {/* Step A: SSH Login */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-amber-400">
              ক) আপনার VPS-এ SSH দিয়ে লগইন ও বেসিক প্যাকেজ আপডেট:
            </h4>
            <button
              type="button"
              onClick={() => onCopy(STEP1_SSH, "SSH & Update Commands")}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>কপি</span>
            </button>
          </div>
          <pre className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
            {STEP1_SSH}
          </pre>
        </div>

        {/* Step B: Upload & Auto Installer */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-amber-400">
              খ) প্রজেক্ট ফাইল VPS-এ তুলে ১-কমান্ডে Node.js + Python + Build সম্পন্ন করুন:
            </h4>
            <button
              type="button"
              onClick={() => onCopy(STEP2_INSTALL, "VPS Auto-Installer Command")}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>কপি</span>
            </button>
          </div>
          <pre className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
            {STEP2_INSTALL}
          </pre>
          <p className="text-[11px] text-slate-400">
            এই স্ক্রিপ্টটি একা একাই Node.js 20, Python নির্ভরতা (SOCKS5 প্রক্সি সাপোর্টসহ), <code className="text-slate-200">npm install &amp;&amp; npm run build</code> এবং <code className="text-slate-200">PM2</code> কনফিগ ফাইল তৈরি করে দেবে।
          </p>
        </div>

        {/* Step C: Launch 24/7 with PM2 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-amber-400">
              গ) ২৪/৭ ব্যাকগ্রাউন্ডে চালু রাখা (PM2 + Reboot Auto-Start):
            </h4>
            <button
              type="button"
              onClick={() => onCopy(STEP3_PM2, "PM2 24/7 Startup Commands")}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>কপি</span>
            </button>
          </div>
          <pre className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-cyan-300 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
            {STEP3_PM2}
          </pre>
          <p className="text-[11px] text-slate-400">
            চালু করার পর ব্রাউজারে <code className="text-amber-300">http://YOUR_VPS_IP:3000</code> ওপেন করে গিল্ড কোড, প্রক্সি ও বট কন্ট্রোল করতে পারবেন।
          </p>
        </div>

        {/* Step D: Monitoring & Restart */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-amber-400">
              ঘ) সার্ভার লগ দেখা এবং কন্ট্রোল করা:
            </h4>
            <button
              type="button"
              onClick={() => onCopy(STEP4_MANAGE, "PM2 Monitor Commands")}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>কপি</span>
            </button>
          </div>
          <pre className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
            {STEP4_MANAGE}
          </pre>
        </div>
      </div>

      {/* Termux Fallback + Common Pitfalls */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-amber-400" />
            <span>মোবাইল Termux-এ বট ইঞ্জিন চালানোর কমান্ড (হালকা টেস্টের জন্য)</span>
          </h3>
          <button
            type="button"
            onClick={() => onCopy(TERMUX_CMD, "Termux Commands")}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Copy className="w-3 h-3" />
            <span>কপি</span>
          </button>
        </div>
        <pre className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
          {TERMUX_CMD}
        </pre>

        <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-4 space-y-2">
          <div className="font-bold text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ব্যান ও ফেইল এড়াতে যে ৫টি ভুল কখনো করবেন না:</span>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-slate-300 leading-relaxed">
            <li>একই IP থেকে ৪–৮টির বেশি নতুন গেস্ট অ্যাকাউন্ট একসাথে তৈরি করবেন না — বড় পুল বানাতে প্রক্সি ব্যবহার করুন।</li>
            <li>নতুন গিল্ডের Level Requirement অবশ্যই <strong>Level 1</strong> ও Join Method <strong>Auto</strong> রাখবেন।</li>
            <li>একটি বট ব্যান/সাসপেন্ড হলেও আগে যা গ্লোরি দিয়েছে তা গিল্ড থেকে কাটা যায় না, তবে নতুন আইডি আগে গিল্ডে জয়েন করে ম্যাচ শুরু করতে হবে।</li>
            <li>অ্যাডভান্সড Guild Wars সেটিংসের ডিফল্ট ভ্যালু (<code className="text-amber-300">123 / 410</code>) না বুঝে বদলাবেন না।</li>
            <li>সরাসরি ফায়ারওয়াল ছাড়া পাবলিক VPS খুললে অবশ্যই শক্ত পাসওয়ার্ড বা SSH key ব্যবহার করবেন।</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
