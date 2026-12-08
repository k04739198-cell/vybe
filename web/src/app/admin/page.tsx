'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  Shield,
  Users,
  Cpu,
  Database,
  Sparkles,
  Video,
  Radio,
  Copy,
  Check,
  RefreshCw,
  LogOut,
  Plus,
  Lock,
  Power,
  AlertTriangle,
} from 'lucide-react';
import { SOCKET_SERVER_URL } from '@/lib/socket';

const ADMIN_SECRET_STORAGE_KEY = 'vybe_admin_secret';
const PUBLIC_APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL || 'https://vybe-two-gamma.vercel.app'
).replace(/\/+$/, '');

type TabKey = 'infra' | 'marketing' | 'moderation';

interface ControlsState {
  aiChatEnabled: boolean;
  decoyVideoEnabled: boolean;
  videoModeEnabled: boolean;
}

interface CampaignStat {
  id: string | null;
  ref_code: string;
  intern_name: string;
  channel: string;
  secret_token: string | null;
  target_verified: number;
  is_active: boolean;
  created_at: string | null;
  landings: number;
  matched: number;
  verified: number;
  convRate: number;
}

interface InternLeaderboardRow {
  intern_name: string;
  target_verified: number;
  campaignsCount: number;
  landings: number;
  matched: number;
  verified: number;
  convRate: number;
}

interface RecentReport {
  id: string;
  session_id: string | null;
  reason: string;
  notes: string;
  status: string;
  created_at: string;
}

interface AdminOverviewData {
  render: {
    rssMb: number;
    heapUsedMb: number;
    ramLimitMb: number;
    uptimeHours: number;
    connectedUsers: number;
    inQueue: number;
    activeHumanRooms: number;
    activeAiRooms: number;
  };
  gemini: {
    rpm: number;
    rpd: number;
    errors429Today: number;
    aiRepliesToday: number;
    fallbackRepliesToday: number;
  };
  video: {
    decoyPreviewsToday: number;
    estR2MbToday: number;
    iceRequestsToday: number;
  };
  supabase: {
    configured: boolean;
    dbSizeMb: number;
    dbLimitMb: number;
    rowCounts: Record<string, number>;
  };
  moderation: {
    openReportsCount: number;
    activeBansCount: number;
    recentReports: RecentReport[];
  };
  controls: ControlsState;
  marketing: {
    totals: {
      landings: number;
      matched: number;
      verified: number;
      convRate: number;
    };
    byCampaign: CampaignStat[];
    byIntern: InternLeaderboardRow[];
  };
}

function getTrafficLight(pct: number) {
  if (pct >= 80) {
    return {
      bar: 'bg-rose-500',
      badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
      label: 'HIGH',
    };
  }
  if (pct >= 60) {
    return {
      bar: 'bg-amber-400',
      badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      label: 'WARN',
    };
  }
  return {
    bar: 'bg-emerald-500',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    label: 'OK',
  };
}

function GuardrailBar({
  title,
  valueLabel,
  pct,
  subtitle,
  icon,
}: {
  title: string;
  valueLabel: string;
  pct: number;
  subtitle: string;
  icon: React.ReactNode;
}) {
  const clampedPct = Math.max(0, Math.min(100, pct));
  const tone = getTrafficLight(clampedPct);

  return (
    <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          {icon}
          <span>{title}</span>
        </div>
        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${tone.badge}`}>
          {tone.label} ({clampedPct.toFixed(0)}%)
        </span>
      </div>
      <div className="text-xl font-bold text-white mb-2">{valueLabel}</div>
      <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden mb-2">
        <div
          className={`h-full transition-all duration-300 ${tone.bar}`}
          style={{ width: `${clampedPct}%` }}
        />
      </div>
      <div className="text-xs text-slate-400">{subtitle}</div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const [secretInput, setSecretInput] = useState('');
  const [adminSecret, setAdminSecret] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('infra');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [savingControl, setSavingControl] = useState<string | null>(null);

  // Create campaign form state
  const [internName, setInternName] = useState('');
  const [refCode, setRefCode] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [targetVerified, setTargetVerified] = useState(50);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingCampaign, setSubmittingCampaign] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchOverview = useCallback(async (secret: string, isInitialUnlock = false) => {
    if (isInitialUnlock) setLoading(true);
    try {
      const res = await fetch(`${SOCKET_SERVER_URL}/api/admin/overview`, {
        headers: { 'x-admin-secret': secret },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 503) {
        const errBody = await res.json().catch(() => ({}));
        setAuthError(errBody.error || 'Unauthorized admin secret');
        window.sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
        setAdminSecret(null);
        setData(null);
        return false;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: AdminOverviewData = await res.json();
      setData(json);
      setAuthError('');
      setLastUpdated(new Date().toLocaleTimeString());
      return true;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to load overview');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(ADMIN_SECRET_STORAGE_KEY);
      if (saved) {
        setAdminSecret(saved);
        fetchOverview(saved, true);
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }, [fetchOverview]);

  useEffect(() => {
    if (!adminSecret || !autoRefresh) return;
    const timer = setInterval(() => {
      fetchOverview(adminSecret, false);
    }, 15000);
    return () => clearInterval(timer);
  }, [adminSecret, autoRefresh, fetchOverview]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = secretInput.trim();
    if (!trimmed) {
      setAuthError('Enter ADMIN_SECRET to continue');
      return;
    }
    const ok = await fetchOverview(trimmed, true);
    if (ok) {
      try {
        window.sessionStorage.setItem(ADMIN_SECRET_STORAGE_KEY, trimmed);
      } catch {
        // Ignore
      }
      setAdminSecret(trimmed);
      setSecretInput('');
    }
  };

  const handleSignOut = () => {
    try {
      window.sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setAdminSecret(null);
    setData(null);
    setAuthError('');
  };

  const handleToggleControl = async (key: keyof ControlsState) => {
    if (!adminSecret || !data) return;
    setSavingControl(key);
    const nextVal = !data.controls[key];
    try {
      const res = await fetch(`${SOCKET_SERVER_URL}/api/admin/controls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-secret': adminSecret,
        },
        body: JSON.stringify({ [key]: nextVal }),
      });
      if (res.ok) {
        const json = await res.json();
        setData((prev) => (prev ? { ...prev, controls: json.controls } : prev));
      }
    } finally {
      setSavingControl(null);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminSecret) return;
    setSubmittingCampaign(true);
    setFormMsg(null);
    try {
      const res = await fetch(`${SOCKET_SERVER_URL}/api/admin/campaigns`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-secret': adminSecret,
        },
        body: JSON.stringify({
          intern_name: internName.trim(),
          ref_code: refCode.trim().toLowerCase(),
          channel,
          target_verified: targetVerified,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormMsg({ type: 'err', text: json.error || 'Failed to create campaign' });
        return;
      }
      setFormMsg({ type: 'ok', text: `Created tracking link for ${json.campaign.ref_code}` });
      setInternName('');
      setRefCode('');
      setTargetVerified(50);
      await fetchOverview(adminSecret, false);
    } catch {
      setFormMsg({ type: 'err', text: 'Network error while creating campaign' });
    } finally {
      setSubmittingCampaign(false);
    }
  };

  const handleToggleCampaign = async (campaign: CampaignStat) => {
    if (!adminSecret || !campaign.id) return;
    const res = await fetch(`${SOCKET_SERVER_URL}/api/admin/campaigns/${campaign.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': adminSecret,
      },
      body: JSON.stringify({ is_active: !campaign.is_active }),
    });
    if (res.ok) {
      await fetchOverview(adminSecret, false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Fallback ignored
    }
  };

  if (!adminSecret) {
    return (
      <div className="min-h-screen bg-[#0f172a] text-white flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-md rounded-2xl bg-[#1e293b] border border-slate-700/80 p-6 shadow-2xl"
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2.5 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Vybe Operations Console</h1>
              <p className="text-xs text-slate-400">Protected by ADMIN_SECRET</p>
            </div>
          </div>

          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Admin Secret Key
          </label>
          <input
            type="password"
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value)}
            placeholder="Paste x-admin-secret..."
            className="w-full rounded-xl bg-[#0f172a] border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 mb-3"
          />

          {authError && (
            <div className="mb-3 rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition"
          >
            {loading ? 'Verifying...' : 'Unlock Dashboard'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f172a] text-white p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Bar */}
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-2xl bg-[#1e293b] border border-slate-700/70 p-4">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-emerald-400" />
              Vybe Infra, Attribution &amp; Moderation
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Live backend: {SOCKET_SERVER_URL} {lastUpdated ? `· Updated ${lastUpdated}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                autoRefresh
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              Auto-refresh 15s: {autoRefresh ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => adminSecret && fetchOverview(adminSecret, false)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Navigation Tabs */}
        <nav className="flex flex-wrap gap-2">
          {[
            { id: 'infra' as TabKey, label: 'Infra & Guardrails', icon: <Cpu className="w-4 h-4" /> },
            { id: 'marketing' as TabKey, label: 'Marketing & Interns', icon: <Users className="w-4 h-4" /> },
            { id: 'moderation' as TabKey, label: 'Moderation & Live', icon: <Shield className="w-4 h-4" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                activeTab === tab.id
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-[#1e293b] border-slate-700/70 text-slate-300 hover:text-white'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>

        {!data ? (
          <div className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-8 text-center text-sm text-slate-300">
            Loading telemetry...
          </div>
        ) : (
          <>
            {/* TAB 1: INFRA & GUARDRAILS */}
            {activeTab === 'infra' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <GuardrailBar
                    title="Render Instance RAM"
                    valueLabel={`${data.render.rssMb} / ${data.render.ramLimitMb} MB`}
                    pct={(data.render.rssMb / data.render.ramLimitMb) * 100}
                    subtitle={`Heap: ${data.render.heapUsedMb} MB · Uptime: ${data.render.uptimeHours}h`}
                    icon={<Cpu className="w-4 h-4 text-sky-400" />}
                  />
                  <GuardrailBar
                    title="Supabase DB Storage"
                    valueLabel={`${data.supabase.dbSizeMb} / ${data.supabase.dbLimitMb} MB`}
                    pct={(data.supabase.dbSizeMb / data.supabase.dbLimitMb) * 100}
                    subtitle={
                      data.supabase.configured
                        ? 'Supabase Postgres Connected'
                        : 'Running In-Memory Fallback (No SUPABASE_URL)'
                    }
                    icon={<Database className="w-4 h-4 text-emerald-400" />}
                  />
                  <GuardrailBar
                    title="Gemini Flash RPM"
                    valueLabel={`${data.gemini.rpm} / 15 RPM`}
                    pct={(data.gemini.rpm / 15) * 100}
                    subtitle={`RPD Today: ${data.gemini.rpd} / 1500 · 429s: ${data.gemini.errors429Today}`}
                    icon={<Sparkles className="w-4 h-4 text-violet-400" />}
                  />
                  <GuardrailBar
                    title="Gemini RPD Quota"
                    valueLabel={`${data.gemini.rpd} / 1500 RPD`}
                    pct={(data.gemini.rpd / 1500) * 100}
                    subtitle={`AI replies: ${data.gemini.aiRepliesToday} · Fallback replies: ${data.gemini.fallbackRepliesToday}`}
                    icon={<Sparkles className="w-4 h-4 text-amber-400" />}
                  />
                  <GuardrailBar
                    title="Cloudflare R2 Decoy Previews"
                    valueLabel={`${data.video.decoyPreviewsToday} clips today`}
                    pct={(data.video.decoyPreviewsToday / 2000) * 100}
                    subtitle={`Est. R2 egress today: ${data.video.estR2MbToday} MB`}
                    icon={<Video className="w-4 h-4 text-pink-400" />}
                  />
                  <GuardrailBar
                    title="Metered TURN / ICE Calls"
                    valueLabel={`${data.video.iceRequestsToday} calls today`}
                    pct={(data.video.iceRequestsToday / 1000) * 100}
                    subtitle="Dynamic TURN credential fetches on entry"
                    icon={<Radio className="w-4 h-4 text-cyan-400" />}
                  />
                </div>

                {/* Live Kill Switches */}
                <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
                  <h2 className="text-base font-bold text-white flex items-center gap-2 mb-4">
                    <Power className="w-4 h-4 text-rose-400" />
                    Runtime Kill Switches (Immediate Zero-Deploy Effect)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      {
                        key: 'aiChatEnabled' as const,
                        label: 'AI Chat (Gemini Calls)',
                        desc: 'Off = skips Gemini API and uses free local texting fallback only.',
                      },
                      {
                        key: 'decoyVideoEnabled' as const,
                        label: 'Decoy Video Previews',
                        desc: 'Off = skips R2 MP4 previews and keeps users in queue-waiting.',
                      },
                      {
                        key: 'videoModeEnabled' as const,
                        label: 'Video Mode Matchmaking',
                        desc: 'Off = pauses live WebRTC video matching under TURN spikes.',
                      },
                    ].map((item) => {
                      const enabled = data.controls[item.key];
                      return (
                        <div
                          key={item.key}
                          className="rounded-xl bg-[#0f172a] border border-slate-700/80 p-4 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm text-white">{item.label}</span>
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                  enabled
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {enabled ? 'ENABLED' : 'PAUSED'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 mt-1.5">{item.desc}</p>
                          </div>
                          <button
                            type="button"
                            disabled={savingControl === item.key}
                            onClick={() => handleToggleControl(item.key)}
                            className={`w-full py-2 rounded-lg text-xs font-bold transition ${
                              enabled
                                ? 'bg-rose-600/80 hover:bg-rose-600 text-white'
                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                          >
                            {savingControl === item.key
                              ? 'Updating...'
                              : enabled
                              ? 'Disable Switch'
                              : 'Enable Switch'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Supabase Row Counts */}
                <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
                  <h2 className="text-base font-bold text-white mb-3">Database Table Row Counts</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {Object.entries(data.supabase.rowCounts).map(([table, count]) => (
                      <div
                        key={table}
                        className="rounded-xl bg-[#0f172a] border border-slate-700/80 p-3"
                      >
                        <div className="text-[11px] text-slate-400 truncate">{table}</div>
                        <div className="text-lg font-bold text-white mt-0.5">{count}</div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: MARKETING & INTERNS */}
            {activeTab === 'marketing' && (
              <div className="space-y-6">
                {/* Summary KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Unique Landings</div>
                    <div className="text-2xl font-bold text-white mt-1">
                      {data.marketing.totals.landings}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Matched Users</div>
                    <div className="text-2xl font-bold text-sky-300 mt-1">
                      {data.marketing.totals.matched}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Verified Active (3+ msgs or 60s+)</div>
                    <div className="text-2xl font-bold text-emerald-400 mt-1">
                      {data.marketing.totals.verified}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Verified Conversion %</div>
                    <div className="text-2xl font-bold text-amber-300 mt-1">
                      {data.marketing.totals.convRate}%
                    </div>
                  </div>
                </div>

                {/* Create Intern Link Form */}
                <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
                  <h2 className="text-base font-bold text-white flex items-center gap-2 mb-4">
                    <Plus className="w-4 h-4 text-indigo-400" />
                    Create Intern Tracking Link
                  </h2>
                  <form
                    onSubmit={handleCreateCampaign}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Intern Name (e.g. Rohan)"
                      value={internName}
                      onChange={(e) => setInternName(e.target.value)}
                      className="rounded-xl bg-[#0f172a] border border-slate-700 px-3 py-2 text-sm text-white placeholder-slate-500"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Ref Code (e.g. rohan_wa)"
                      value={refCode}
                      onChange={(e) => setRefCode(e.target.value)}
                      className="rounded-xl bg-[#0f172a] border border-slate-700 px-3 py-2 text-sm text-white placeholder-slate-500"
                    />
                    <select
                      value={channel}
                      onChange={(e) => setChannel(e.target.value)}
                      className="rounded-xl bg-[#0f172a] border border-slate-700 px-3 py-2 text-sm text-white"
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="instagram">Instagram</option>
                      <option value="bot">Bot</option>
                      <option value="telegram">Telegram</option>
                      <option value="discord">Discord</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={targetVerified}
                      onChange={(e) => setTargetVerified(Number(e.target.value) || 50)}
                      placeholder="Target Verified"
                      className="rounded-xl bg-[#0f172a] border border-slate-700 px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={submittingCampaign}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white"
                    >
                      {submittingCampaign ? 'Creating...' : 'Create Link'}
                    </button>
                  </form>
                  {formMsg && (
                    <p
                      className={`text-xs mt-3 ${
                        formMsg.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formMsg.text}
                    </p>
                  )}
                </section>

                {/* Intern Leaderboard */}
                {data.marketing.byIntern.length > 0 && (
                  <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5 overflow-x-auto">
                    <h2 className="text-base font-bold text-white mb-3">Intern Leaderboard</h2>
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase text-slate-400 border-b border-slate-700">
                        <tr>
                          <th className="py-2 pr-4">Intern</th>
                          <th className="py-2 pr-4">Links</th>
                          <th className="py-2 pr-4">Landings</th>
                          <th className="py-2 pr-4">Matched</th>
                          <th className="py-2 pr-4">Verified Active</th>
                          <th className="py-2 pr-4">Target</th>
                          <th className="py-2">Conv %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {data.marketing.byIntern.map((intern) => (
                          <tr key={intern.intern_name}>
                            <td className="py-2.5 pr-4 font-semibold text-white">
                              {intern.intern_name}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-300">{intern.campaignsCount}</td>
                            <td className="py-2.5 pr-4 text-slate-200">{intern.landings}</td>
                            <td className="py-2.5 pr-4 text-sky-300">{intern.matched}</td>
                            <td className="py-2.5 pr-4 font-bold text-emerald-400">
                              {intern.verified}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-400">{intern.target_verified}</td>
                            <td className="py-2.5 text-amber-300">{intern.convRate}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}

                {/* All Campaign Links Table */}
                <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5 overflow-x-auto">
                  <h2 className="text-base font-bold text-white mb-3">
                    Campaign Attribution Breakdown
                  </h2>
                  {data.marketing.byCampaign.length === 0 ? (
                    <p className="text-sm text-slate-400">No referral traffic or campaigns yet.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase text-slate-400 border-b border-slate-700">
                        <tr>
                          <th className="py-2 pr-4">Intern</th>
                          <th className="py-2 pr-4">Ref Code</th>
                          <th className="py-2 pr-4">Channel</th>
                          <th className="py-2 pr-4">Landings</th>
                          <th className="py-2 pr-4">Matched</th>
                          <th className="py-2 pr-4">Verified Active</th>
                          <th className="py-2 pr-4">Conv %</th>
                          <th className="py-2 pr-4">Copy Links</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {data.marketing.byCampaign.map((row) => {
                          const refLink = `${PUBLIC_APP_URL}/?ref=${row.ref_code}`;
                          const statsLink = row.secret_token
                            ? `${PUBLIC_APP_URL}/stats/${row.secret_token}`
                            : null;
                          const refKey = `ref_${row.ref_code}`;
                          const statsKey = `stats_${row.ref_code}`;

                          return (
                            <tr key={row.id || row.ref_code}>
                              <td className="py-3 pr-4 font-medium text-white">{row.intern_name}</td>
                              <td className="py-3 pr-4 font-mono text-xs text-indigo-300">
                                {row.ref_code}
                              </td>
                              <td className="py-3 pr-4 capitalize text-slate-300">{row.channel}</td>
                              <td className="py-3 pr-4 text-white">{row.landings}</td>
                              <td className="py-3 pr-4 text-sky-300">{row.matched}</td>
                              <td className="py-3 pr-4 font-bold text-emerald-400">
                                {row.verified}
                              </td>
                              <td className="py-3 pr-4 text-amber-300">{row.convRate}%</td>
                              <td className="py-3 pr-4">
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(refKey, refLink)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200"
                                  >
                                    {copiedKey === refKey ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    Ref URL
                                  </button>
                                  {statsLink && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopy(statsKey, statsLink)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-xs text-indigo-200"
                                    >
                                      {copiedKey === statsKey ? (
                                        <Check className="w-3 h-3 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      Stats URL
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3">
                                {row.id ? (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCampaign(row)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                                      row.is_active
                                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                        : 'bg-slate-800 border-slate-700 text-slate-400'
                                    }`}
                                  >
                                    {row.is_active ? 'Active' : 'Paused'}
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-500">Organic/Ad-hoc</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </section>
              </div>
            )}

            {/* TAB 3: MODERATION & LIVE */}
            {activeTab === 'moderation' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Connected Sockets</div>
                    <div className="text-2xl font-bold text-white mt-1">
                      {data.render.connectedUsers}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Waiting Queue</div>
                    <div className="text-2xl font-bold text-sky-300 mt-1">
                      {data.render.inQueue}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Human Rooms</div>
                    <div className="text-2xl font-bold text-emerald-400 mt-1">
                      {data.render.activeHumanRooms}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">AI Chat Rooms</div>
                    <div className="text-2xl font-bold text-violet-300 mt-1">
                      {data.render.activeAiRooms}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Open Reports</div>
                    <div className="text-2xl font-bold text-amber-300 mt-1">
                      {data.moderation.openReportsCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
                    <div className="text-xs text-slate-400">Active IP Bans</div>
                    <div className="text-2xl font-bold text-rose-400 mt-1">
                      {data.moderation.activeBansCount}
                    </div>
                  </div>
                </div>

                <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5 overflow-x-auto">
                  <h2 className="text-base font-bold text-white flex items-center gap-2 mb-3">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    Recent Moderation Reports (Last 10)
                  </h2>
                  {data.moderation.recentReports.length === 0 ? (
                    <p className="text-sm text-slate-400">No moderation reports logged yet.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase text-slate-400 border-b border-slate-700">
                        <tr>
                          <th className="py-2 pr-4">Time</th>
                          <th className="py-2 pr-4">Reason</th>
                          <th className="py-2 pr-4">Session ID</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {data.moderation.recentReports.map((rep) => (
                          <tr key={rep.id}>
                            <td className="py-2.5 pr-4 text-xs text-slate-400 whitespace-nowrap">
                              {new Date(rep.created_at).toLocaleString()}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-200 text-xs font-medium">
                                {rep.reason}
                              </span>
                            </td>
                            <td className="py-2.5 pr-4 font-mono text-xs text-slate-300">
                              {rep.session_id || '—'}
                            </td>
                            <td className="py-2.5 pr-4 capitalize text-slate-300">{rep.status}</td>
                            <td className="py-2.5 text-xs text-slate-400 max-w-xs truncate">
                              {rep.notes || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
