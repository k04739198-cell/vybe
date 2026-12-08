// ==============================================================================
// Vybe Referral Attribution, Intern Campaigns & Infra DB Stats Store
// ==============================================================================

const crypto = require('crypto');
const { supabase } = require('./client');

const VALID_CHANNELS = new Set(['whatsapp', 'instagram', 'bot', 'telegram', 'discord', 'other']);

// In-memory fallbacks when Supabase is not configured (local dev/tests)
const memCampaigns = [];
const memAttributions = new Map(); // `${deviceId}::${refCode}` -> row

function sanitizeRefCode(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return /^[a-z0-9_-]{1,40}$/.test(cleaned) ? cleaned : '';
}

function sanitizeDeviceId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_-]{4,80}$/.test(cleaned) ? cleaned : '';
}

function computeConvRate(landings, verified) {
  if (!landings || landings <= 0) return 0;
  return Number(((verified / landings) * 100).toFixed(1));
}

function generateSecretToken() {
  return crypto.randomBytes(12).toString('base64url').slice(0, 16);
}

/**
 * Record an initial landing visit for (deviceId, refCode) without overwriting
 * higher engagement metrics if the device has already interacted earlier.
 */
async function recordRefVisit({ deviceId, refCode, mode = 'chat' }) {
  const cleanDevice = sanitizeDeviceId(deviceId);
  const cleanRef = sanitizeRefCode(refCode);
  if (!cleanDevice || !cleanRef) {
    return { ok: false, error: 'Invalid deviceId or refCode' };
  }

  const normalizedMode = mode === 'video' ? 'video' : 'chat';

  if (supabase) {
    const { error } = await supabase
      .from('referral_attributions')
      .upsert(
        {
          device_id: cleanDevice,
          ref_code: cleanRef,
          first_mode: normalizedMode,
        },
        { onConflict: 'device_id,ref_code', ignoreDuplicates: true }
      );

    if (error) {
      console.error('[SUPABASE ERROR] recordRefVisit:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, refCode: cleanRef };
  }

  const key = `${cleanDevice}::${cleanRef}`;
  if (!memAttributions.has(key)) {
    const now = new Date().toISOString();
    memAttributions.set(key, {
      id: `attr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      device_id: cleanDevice,
      ref_code: cleanRef,
      first_mode: normalizedMode,
      matched_human: false,
      matched_ai: false,
      messages_sent: 0,
      active_seconds: 0,
      is_verified_active: false,
      created_at: now,
      updated_at: now,
    });
  }
  return { ok: true, refCode: cleanRef };
}

/**
 * Flush session engagement deltas on verified threshold or socket disconnect.
 * Never overwrites higher existing engagement counts.
 */
async function flushAttributionEngagement({
  deviceId,
  refCode,
  firstMode = 'chat',
  matchedHuman = false,
  matchedAi = false,
  deltaMessages = 0,
  deltaSeconds = 0,
  isVerifiedActive = false,
}) {
  const cleanDevice = sanitizeDeviceId(deviceId);
  const cleanRef = sanitizeRefCode(refCode);
  if (!cleanDevice || !cleanRef) return null;

  const safeDeltaMsgs = Math.max(0, Math.floor(deltaMessages || 0));
  const safeDeltaSecs = Math.max(0, Math.floor(deltaSeconds || 0));
  const normalizedMode = firstMode === 'video' ? 'video' : 'chat';

  if (supabase) {
    const { data: existing, error: fetchErr } = await supabase
      .from('referral_attributions')
      .select('first_mode, matched_human, matched_ai, messages_sent, active_seconds, is_verified_active')
      .eq('device_id', cleanDevice)
      .eq('ref_code', cleanRef)
      .maybeSingle();

    if (fetchErr) {
      console.error('[SUPABASE ERROR] flushAttributionEngagement read:', fetchErr.message);
      return null;
    }

    const totalMessages = (existing?.messages_sent || 0) + safeDeltaMsgs;
    const totalSeconds = (existing?.active_seconds || 0) + safeDeltaSecs;
    const verified = Boolean(
      existing?.is_verified_active || isVerifiedActive || totalMessages >= 3 || totalSeconds >= 60
    );

    const payload = {
      device_id: cleanDevice,
      ref_code: cleanRef,
      first_mode: existing?.first_mode || normalizedMode,
      matched_human: Boolean(existing?.matched_human || matchedHuman),
      matched_ai: Boolean(existing?.matched_ai || matchedAi),
      messages_sent: totalMessages,
      active_seconds: totalSeconds,
      is_verified_active: verified,
      updated_at: new Date().toISOString(),
    };

    const { data: saved, error: upsertErr } = await supabase
      .from('referral_attributions')
      .upsert(payload, { onConflict: 'device_id,ref_code' })
      .select()
      .maybeSingle();

    if (upsertErr) {
      console.error('[SUPABASE ERROR] flushAttributionEngagement upsert:', upsertErr.message);
      return null;
    }
    return saved;
  }

  const key = `${cleanDevice}::${cleanRef}`;
  const existing = memAttributions.get(key);
  const totalMessages = (existing?.messages_sent || 0) + safeDeltaMsgs;
  const totalSeconds = (existing?.active_seconds || 0) + safeDeltaSecs;
  const verified = Boolean(
    existing?.is_verified_active || isVerifiedActive || totalMessages >= 3 || totalSeconds >= 60
  );
  const now = new Date().toISOString();

  const updated = {
    id: existing?.id || `attr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    device_id: cleanDevice,
    ref_code: cleanRef,
    first_mode: existing?.first_mode || normalizedMode,
    matched_human: Boolean(existing?.matched_human || matchedHuman),
    matched_ai: Boolean(existing?.matched_ai || matchedAi),
    messages_sent: totalMessages,
    active_seconds: totalSeconds,
    is_verified_active: verified,
    created_at: existing?.created_at || now,
    updated_at: now,
  };
  memAttributions.set(key, updated);
  return updated;
}

async function listCampaigns() {
  if (supabase) {
    const { data, error } = await supabase
      .from('intern_campaigns')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[SUPABASE ERROR] listCampaigns:', error.message);
      return [];
    }
    return data || [];
  }
  return [...memCampaigns].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

async function createCampaign({ internName, refCode, channel, targetVerified = 50 }) {
  const cleanName = typeof internName === 'string' ? internName.trim().slice(0, 80) : '';
  const cleanRef = sanitizeRefCode(refCode);
  const cleanChannel = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  const parsedTarget = Math.max(1, Math.min(100000, Number.parseInt(targetVerified, 10) || 50));

  if (!cleanName) return { error: 'intern_name is required', status: 400 };
  if (!cleanRef) return { error: 'ref_code must match [a-z0-9_-]{1,40}', status: 400 };
  if (!VALID_CHANNELS.has(cleanChannel)) {
    return { error: 'Invalid channel', status: 400 };
  }

  const record = {
    intern_name: cleanName,
    ref_code: cleanRef,
    channel: cleanChannel,
    secret_token: generateSecretToken(),
    target_verified: parsedTarget,
    is_active: true,
  };

  if (supabase) {
    const { data, error } = await supabase
      .from('intern_campaigns')
      .insert([record])
      .select()
      .single();

    if (error) {
      const isConflict = error.code === '23505' || /duplicate/i.test(error.message);
      return { error: isConflict ? 'ref_code already exists' : error.message, status: isConflict ? 409 : 500 };
    }
    return { campaign: data, status: 201 };
  }

  if (memCampaigns.some((c) => c.ref_code === cleanRef)) {
    return { error: 'ref_code already exists', status: 409 };
  }
  const memRow = {
    id: crypto.randomUUID(),
    ...record,
    created_at: new Date().toISOString(),
  };
  memCampaigns.push(memRow);
  return { campaign: memRow, status: 201 };
}

async function toggleCampaignActive(id, isActive) {
  if (!id || typeof isActive !== 'boolean') {
    return { error: 'Valid id and boolean is_active required', status: 400 };
  }

  if (supabase) {
    const { data, error } = await supabase
      .from('intern_campaigns')
      .update({ is_active: isActive })
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) return { error: error.message, status: 500 };
    if (!data) return { error: 'Campaign not found', status: 404 };
    return { campaign: data, status: 200 };
  }

  const found = memCampaigns.find((c) => c.id === id);
  if (!found) return { error: 'Campaign not found', status: 404 };
  found.is_active = isActive;
  return { campaign: found, status: 200 };
}

async function fetchAllAttributions() {
  if (supabase) {
    const { data, error } = await supabase
      .from('referral_attributions')
      .select('ref_code, matched_human, matched_ai, is_verified_active');
    if (error) {
      console.error('[SUPABASE ERROR] fetchAllAttributions:', error.message);
      return [];
    }
    return data || [];
  }
  return Array.from(memAttributions.values());
}

/**
 * Build marketing overview aggregated by campaign & by intern.
 * Includes unregistered ref_codes found in referral_attributions so test visits
 * and organic tags always appear.
 */
async function getMarketingOverview() {
  const [campaigns, attributions] = await Promise.all([listCampaigns(), fetchAllAttributions()]);

  const statsByRef = new Map();
  let totalLandings = 0;
  let totalMatched = 0;
  let totalVerified = 0;

  for (const row of attributions) {
    const ref = row.ref_code;
    if (!statsByRef.has(ref)) {
      statsByRef.set(ref, { landings: 0, matched: 0, verified: 0 });
    }
    const bucket = statsByRef.get(ref);
    bucket.landings += 1;
    totalLandings += 1;
    if (row.matched_human || row.matched_ai) {
      bucket.matched += 1;
      totalMatched += 1;
    }
    if (row.is_verified_active) {
      bucket.verified += 1;
      totalVerified += 1;
    }
  }

  const seenRefs = new Set();
  const byCampaign = campaigns.map((c) => {
    seenRefs.add(c.ref_code);
    const counts = statsByRef.get(c.ref_code) || { landings: 0, matched: 0, verified: 0 };
    return {
      id: c.id,
      ref_code: c.ref_code,
      intern_name: c.intern_name,
      channel: c.channel,
      secret_token: c.secret_token,
      target_verified: c.target_verified,
      is_active: c.is_active,
      created_at: c.created_at,
      landings: counts.landings,
      matched: counts.matched,
      verified: counts.verified,
      convRate: computeConvRate(counts.landings, counts.verified),
    };
  });

  // Include any ad-hoc ?ref= codes observed in referral_attributions not yet in intern_campaigns
  for (const [ref, counts] of statsByRef.entries()) {
    if (!seenRefs.has(ref)) {
      byCampaign.push({
        id: null,
        ref_code: ref,
        intern_name: 'Unassigned',
        channel: 'other',
        secret_token: null,
        target_verified: 50,
        is_active: true,
        created_at: null,
        landings: counts.landings,
        matched: counts.matched,
        verified: counts.verified,
        convRate: computeConvRate(counts.landings, counts.verified),
      });
    }
  }

  // Group registered campaigns by intern_name
  const internMap = new Map();
  for (const entry of byCampaign) {
    if (!entry.id) continue;
    if (!internMap.has(entry.intern_name)) {
      internMap.set(entry.intern_name, {
        intern_name: entry.intern_name,
        target_verified: 0,
        campaignsCount: 0,
        landings: 0,
        matched: 0,
        verified: 0,
      });
    }
    const intern = internMap.get(entry.intern_name);
    intern.target_verified += entry.target_verified || 0;
    intern.campaignsCount += 1;
    intern.landings += entry.landings;
    intern.matched += entry.matched;
    intern.verified += entry.verified;
  }

  const byIntern = Array.from(internMap.values())
    .map((i) => ({
      ...i,
      convRate: computeConvRate(i.landings, i.verified),
    }))
    .sort((a, b) => b.verified - a.verified || b.landings - a.landings);

  return {
    totals: {
      landings: totalLandings,
      matched: totalMatched,
      verified: totalVerified,
      convRate: computeConvRate(totalLandings, totalVerified),
    },
    byCampaign,
    byIntern,
  };
}

/**
 * Public intern scorecard lookup by secret_token.
 * Returns ONLY that intern's own metrics and active campaign links.
 */
async function getInternStatsByToken(token) {
  if (!token || typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(token.trim())) {
    return null;
  }
  const cleanToken = token.trim();

  let targetCampaign = null;
  let allInternCampaigns = [];
  let attributions = [];

  if (supabase) {
    const { data: camp, error } = await supabase
      .from('intern_campaigns')
      .select('id, ref_code, intern_name, channel, target_verified, is_active')
      .eq('secret_token', cleanToken)
      .maybeSingle();

    if (error || !camp || !camp.is_active) {
      return null;
    }
    targetCampaign = camp;

    const { data: siblingCamps } = await supabase
      .from('intern_campaigns')
      .select('id, ref_code, intern_name, channel, target_verified, is_active')
      .eq('intern_name', camp.intern_name)
      .eq('is_active', true);

    allInternCampaigns = siblingCamps && siblingCamps.length > 0 ? siblingCamps : [camp];
    const refCodes = allInternCampaigns.map((c) => c.ref_code);

    const { data: rows } = await supabase
      .from('referral_attributions')
      .select('ref_code, matched_human, matched_ai, is_verified_active')
      .in('ref_code', refCodes);

    attributions = rows || [];
  } else {
    targetCampaign = memCampaigns.find((c) => c.secret_token === cleanToken && c.is_active) || null;
    if (!targetCampaign) return null;

    allInternCampaigns = memCampaigns.filter(
      (c) => c.intern_name === targetCampaign.intern_name && c.is_active
    );
    const refSet = new Set(allInternCampaigns.map((c) => c.ref_code));
    attributions = Array.from(memAttributions.values()).filter((r) => refSet.has(r.ref_code));
  }

  const byRef = new Map();
  for (const row of attributions) {
    if (!byRef.has(row.ref_code)) {
      byRef.set(row.ref_code, { landings: 0, matched: 0, verified: 0 });
    }
    const b = byRef.get(row.ref_code);
    b.landings += 1;
    if (row.matched_human || row.matched_ai) b.matched += 1;
    if (row.is_verified_active) b.verified += 1;
  }

  let totalLandings = 0;
  let totalMatched = 0;
  let totalVerified = 0;
  let totalTarget = 0;
  const channelMap = new Map();

  const campaigns = allInternCampaigns.map((c) => {
    const counts = byRef.get(c.ref_code) || { landings: 0, matched: 0, verified: 0 };
    totalLandings += counts.landings;
    totalMatched += counts.matched;
    totalVerified += counts.verified;
    totalTarget += c.target_verified || 0;

    if (!channelMap.has(c.channel)) {
      channelMap.set(c.channel, { channel: c.channel, landings: 0, matched: 0, verified_active: 0 });
    }
    const ch = channelMap.get(c.channel);
    ch.landings += counts.landings;
    ch.matched += counts.matched;
    ch.verified_active += counts.verified;

    return {
      ref_code: c.ref_code,
      channel: c.channel,
      target_verified: c.target_verified,
      landings: counts.landings,
      matched: counts.matched,
      verified_active: counts.verified,
      conversion_rate: computeConvRate(counts.landings, counts.verified),
    };
  });

  const byChannel = Array.from(channelMap.values()).map((ch) => ({
    ...ch,
    conversion_rate: computeConvRate(ch.landings, ch.verified_active),
  }));

  return {
    intern_name: targetCampaign.intern_name,
    target_verified: totalTarget || targetCampaign.target_verified,
    landings: totalLandings,
    matched: totalMatched,
    verified_active: totalVerified,
    conversion_rate: computeConvRate(totalLandings, totalVerified),
    by_channel: byChannel,
    campaigns,
  };
}

/**
 * Query Supabase DB size + table row counts + moderation summary cleanly.
 */
async function getSupabaseAdminStats(reportLogsFallback = []) {
  if (!supabase) {
    const memCounts = {
      reports: reportLogsFallback.length,
      banned_ips: 0,
      sessions: 0,
      analytics_events: 0,
      intern_campaigns: memCampaigns.length,
      referral_attributions: memAttributions.size,
    };
    return {
      supabase: {
        configured: false,
        dbSizeMb: 0,
        dbLimitMb: 500,
        rowCounts: memCounts,
      },
      moderation: {
        openReportsCount: reportLogsFallback.length,
        activeBansCount: 0,
        recentReports: reportLogsFallback.slice(-10).reverse().map((r) => ({
          id: r.id,
          session_id: r.sessionId || null,
          reason: r.reason || 'unspecified',
          notes: r.notes || '',
          status: 'pending',
          created_at: r.createdAt,
        })),
      },
    };
  }

  const [rpcRes, openReportsRes, activeBansRes, recentReportsRes] = await Promise.all([
    supabase.rpc('get_infra_db_stats'),
    supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('banned_ips').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase
      .from('reports')
      .select('id, session_id, reason, notes, status, created_at')
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  const rpcData = !rpcRes.error && rpcRes.data ? rpcRes.data : {};

  return {
    supabase: {
      configured: true,
      dbSizeMb: Number(rpcData.db_size_mb || 0),
      dbLimitMb: 500,
      rowCounts: rpcData.row_counts || {
        reports: 0,
        banned_ips: 0,
        sessions: 0,
        analytics_events: 0,
        intern_campaigns: 0,
        referral_attributions: 0,
      },
    },
    moderation: {
      openReportsCount: openReportsRes.count || 0,
      activeBansCount: activeBansRes.count || 0,
      recentReports: recentReportsRes.data || [],
    },
  };
}

module.exports = {
  sanitizeRefCode,
  sanitizeDeviceId,
  recordRefVisit,
  flushAttributionEngagement,
  listCampaigns,
  createCampaign,
  toggleCampaignActive,
  getMarketingOverview,
  getInternStatsByToken,
  getSupabaseAdminStats,
};
