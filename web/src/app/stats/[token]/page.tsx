'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Award, Copy, Check, Users, CheckCircle2, Sparkles, RefreshCw } from 'lucide-react';
import { SOCKET_SERVER_URL } from '@/lib/socket';

const PUBLIC_APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL || 'https://vybe-two-gamma.vercel.app'
).replace(/\/+$/, '');

interface ChannelBreakdown {
  channel: string;
  landings: number;
  matched: number;
  verified_active: number;
  conversion_rate: number;
}

interface CampaignLinkStats {
  ref_code: string;
  channel: string;
  target_verified: number;
  landings: number;
  matched: number;
  verified_active: number;
  conversion_rate: number;
}

interface InternScorecard {
  intern_name: string;
  target_verified: number;
  landings: number;
  matched: number;
  verified_active: number;
  conversion_rate: number;
  by_channel: ChannelBreakdown[];
  campaigns: CampaignLinkStats[];
}

export default function InternStatsPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [data, setData] = useState<InternScorecard | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadScorecard = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${SOCKET_SERVER_URL}/api/intern/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('This scorecard link is invalid or no longer active.');
        setData(null);
        return;
      }
      const json: InternScorecard = await res.json();
      setData(json);
      setError('');
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadScorecard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCopy = async (refCode: string) => {
    const url = `${PUBLIC_APP_URL}/?ref=${refCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(refCode);
      setTimeout(() => setCopiedCode((prev) => (prev === refCode ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#0f172a] text-white flex items-center justify-center p-4">
        <div className="text-sm text-slate-300">Loading your Vybe scorecard...</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#0f172a] text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-[#1e293b] border border-slate-700/70 p-6 text-center">
          <h1 className="text-lg font-bold text-white mb-2">Scorecard Unavailable</h1>
          <p className="text-sm text-slate-400">{error || 'Invalid scorecard token.'}</p>
        </div>
      </div>
    );
  }

  const progressPct = Math.min(
    100,
    Math.round((data.verified_active / Math.max(1, data.target_verified)) * 100)
  );

  return (
    <div className="min-h-screen bg-[#0f172a] text-white px-4 py-6 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header Card */}
        <header className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-400">
                Vybe Growth Scorecard
              </div>
              <h1 className="text-xl font-bold text-white">{data.intern_name}</h1>
            </div>
          </div>
          <button
            type="button"
            onClick={loadScorecard}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </header>

        {/* Goal Progress */}
        <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="font-semibold text-white">Verified Active Progress</span>
            <span className="font-bold text-emerald-400">
              {data.verified_active} / {data.target_verified} ({progressPct}%)
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden mb-2">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-400">
            Users count as Verified Active once they stay 60s+ or send 3+ real messages on Vybe.
          </p>
        </section>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Users className="w-3.5 h-3.5" />
              Landings
            </div>
            <div className="text-2xl font-bold text-white mt-1">{data.landings}</div>
          </div>
          <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Sparkles className="w-3.5 h-3.5" />
              Matched
            </div>
            <div className="text-2xl font-bold text-sky-300 mt-1">{data.matched}</div>
          </div>
          <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              Verified
            </div>
            <div className="text-2xl font-bold text-emerald-400 mt-1">{data.verified_active}</div>
          </div>
          <div className="rounded-xl bg-[#1e293b] border border-slate-700/70 p-4">
            <div className="text-xs text-slate-400">Conversion %</div>
            <div className="text-2xl font-bold text-amber-300 mt-1">{data.conversion_rate}%</div>
          </div>
        </div>

        {/* Channel Breakdown */}
        <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
          <h2 className="text-sm font-bold text-white mb-3">Channel Breakdown</h2>
          <div className="space-y-2.5">
            {data.by_channel.map((ch) => (
              <div
                key={ch.channel}
                className="rounded-xl bg-[#0f172a] border border-slate-700/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="capitalize font-semibold text-sm text-white">{ch.channel}</span>
                <div className="flex items-center gap-4 text-xs text-slate-300">
                  <span>Landings: {ch.landings}</span>
                  <span>Matched: {ch.matched}</span>
                  <span className="text-emerald-400 font-semibold">
                    Verified: {ch.verified_active}
                  </span>
                  <span className="text-amber-300">{ch.conversion_rate}%</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Active Campaign Links */}
        <section className="rounded-2xl bg-[#1e293b] border border-slate-700/70 p-5">
          <h2 className="text-sm font-bold text-white mb-3">Your Active Tracking Links</h2>
          <div className="space-y-3">
            {data.campaigns.map((camp) => {
              const trackingUrl = `${PUBLIC_APP_URL}/?ref=${camp.ref_code}`;
              return (
                <div
                  key={camp.ref_code}
                  className="rounded-xl bg-[#0f172a] border border-slate-700/80 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                      <span className="uppercase font-semibold text-indigo-300">
                        {camp.channel}
                      </span>
                      <span>·</span>
                      <span>
                        {camp.verified_active} verified / {camp.landings} landings
                      </span>
                    </div>
                    <div className="font-mono text-xs text-slate-200 truncate">{trackingUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(camp.ref_code)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                  >
                    {copiedCode === camp.ref_code ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Link
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
