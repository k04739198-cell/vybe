-- ==============================================================================
-- Vybe Database Schema (Supabase / PostgreSQL)
-- ==============================================================================

-- 1. Moderation Reports Table
CREATE TABLE IF NOT EXISTS public.reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id TEXT,
    reporter_ip_hash TEXT NOT NULL,
    reported_peer_id TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN (
        'csam_underage',
        'harassment_bullying',
        'unwanted_nudity',
        'spam_bot',
        'violence_threats',
        'unspecified'
    )),
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'actioned', 'dismissed')),
    action_taken TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for repeat offender detection (3 reports within 10 minutes)
CREATE INDEX IF NOT EXISTS idx_reports_reported_peer ON public.reports (reported_peer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON public.reports (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports (status);

-- 2. Banned IPs / Device Fingerprints Table
CREATE TABLE IF NOT EXISTS public.banned_ips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ip_hash TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL,
    banned_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    banned_until TIMESTAMPTZ, -- NULL means permanent ban
    is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_banned_ips_hash ON public.banned_ips (ip_hash) WHERE is_active = true;

-- 3. Video Sessions Analytics Table (Zero PII stored)
CREATE TABLE IF NOT EXISTS public.sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id TEXT NOT NULL,
    peer1_id TEXT,
    peer2_id TEXT,
    interest_tag TEXT DEFAULT 'all',
    duration_seconds INTEGER DEFAULT 0,
    ended_reason TEXT, -- 'skipped', 'disconnected', 'reported'
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_room_id ON public.sessions (room_id);
CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON public.sessions (created_at DESC);

-- 4. Custom Platform Analytics Events (Cold-start decoys, skips, ad impressions)
CREATE TABLE IF NOT EXISTS public.analytics_events (
    id BIGSERIAL PRIMARY KEY,
    event_name TEXT NOT NULL, -- e.g. 'decoy_triggered', 'real_match', 'ad_impression', 'age_verified'
    payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_analytics_event_name ON public.analytics_events (event_name, created_at DESC);

-- 5. Row Level Security (RLS)
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banned_ips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

-- Service role has full access (server backend)
CREATE POLICY "Service role full access on reports" ON public.reports
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access on banned_ips" ON public.banned_ips
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access on sessions" ON public.sessions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access on analytics" ON public.analytics_events
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 6. Intern Campaigns (Anti-Fake-Click Attribution & Scorecard Tokens)
CREATE TABLE IF NOT EXISTS public.intern_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ref_code TEXT UNIQUE NOT NULL CHECK (ref_code ~ '^[a-z0-9_-]{1,40}$'),
    intern_name TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'instagram', 'bot', 'telegram', 'discord', 'other')),
    secret_token TEXT UNIQUE NOT NULL,
    target_verified INTEGER NOT NULL DEFAULT 50,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_intern_campaigns_ref_code ON public.intern_campaigns (ref_code);
CREATE INDEX IF NOT EXISTS idx_intern_campaigns_secret_token ON public.intern_campaigns (secret_token);

-- 7. Referral Attributions (Device-level Anti-Fake-Click Engagement)
CREATE TABLE IF NOT EXISTS public.referral_attributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id TEXT NOT NULL,
    ref_code TEXT NOT NULL,
    first_mode TEXT DEFAULT 'chat',
    matched_human BOOLEAN NOT NULL DEFAULT false,
    matched_ai BOOLEAN NOT NULL DEFAULT false,
    messages_sent INTEGER NOT NULL DEFAULT 0,
    active_seconds INTEGER NOT NULL DEFAULT 0,
    is_verified_active BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE (device_id, ref_code)
);

CREATE INDEX IF NOT EXISTS idx_referral_attributions_ref_code ON public.referral_attributions (ref_code);
CREATE INDEX IF NOT EXISTS idx_referral_attributions_verified ON public.referral_attributions (ref_code, is_verified_active);

-- Row Level Security (RLS) for Phase 3 tables
ALTER TABLE public.intern_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_attributions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intern_campaigns" ON public.intern_campaigns
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access on referral_attributions" ON public.referral_attributions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 8. Live Infrastructure DB Size & Row Count Telemetry RPC
CREATE OR REPLACE FUNCTION public.get_infra_db_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_db_size_mb NUMERIC;
    v_reports BIGINT;
    v_banned_ips BIGINT;
    v_sessions BIGINT;
    v_analytics_events BIGINT;
    v_intern_campaigns BIGINT;
    v_referral_attributions BIGINT;
BEGIN
    SELECT ROUND((pg_database_size(current_database()) / 1048576.0)::numeric, 2) INTO v_db_size_mb;
    SELECT COUNT(*) INTO v_reports FROM public.reports;
    SELECT COUNT(*) INTO v_banned_ips FROM public.banned_ips;
    SELECT COUNT(*) INTO v_sessions FROM public.sessions;
    SELECT COUNT(*) INTO v_analytics_events FROM public.analytics_events;
    SELECT COUNT(*) INTO v_intern_campaigns FROM public.intern_campaigns;
    SELECT COUNT(*) INTO v_referral_attributions FROM public.referral_attributions;

    RETURN jsonb_build_object(
        'db_size_mb', COALESCE(v_db_size_mb, 0),
        'row_counts', jsonb_build_object(
            'reports', COALESCE(v_reports, 0),
            'banned_ips', COALESCE(v_banned_ips, 0),
            'sessions', COALESCE(v_sessions, 0),
            'analytics_events', COALESCE(v_analytics_events, 0),
            'intern_campaigns', COALESCE(v_intern_campaigns, 0),
            'referral_attributions', COALESCE(v_referral_attributions, 0)
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_infra_db_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_infra_db_stats() TO service_role;
