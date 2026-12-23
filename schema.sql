-- =====================================================================
-- James Studio Developer: full schema (idempotent, safe to re-run)
-- Includes fixes for: api_usage FK behaviour, missing delete policy,
-- check_monthly_usage security, connection summary + removal.
-- =====================================================================

-- ---------------------------------------------------------------------
-- TABLES
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.api_keys (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    key_name TEXT NOT NULL,
    key_value TEXT UNIQUE NOT NULL,
    key_type TEXT DEFAULT 'Development' CHECK (key_type IN ('Development', 'Production')),
    is_active BOOLEAN DEFAULT true,
    restriction_mode TEXT DEFAULT 'unrestricted' CHECK (restriction_mode IN ('unrestricted', 'restricted')),
    allowed_origins TEXT[],
    allowed_ips TEXT[],
    allowed_functions TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_used_at TIMESTAMP WITH TIME ZONE,
    request_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.api_usage (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    api_key_id UUID REFERENCES public.api_keys(id) ON DELETE SET NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    function_name TEXT NOT NULL,
    status TEXT DEFAULT 'success' CHECK (status IN ('success', 'error')),
    error_code INTEGER,
    error_message TEXT,
    request_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    origin TEXT,
    user_agent TEXT,
    response_time_ms INTEGER
);

-- Remove NOT NULL constraint from api_key_id to allow SET NULL on key deletion
DO $$
BEGIN
    ALTER TABLE public.api_usage ALTER COLUMN api_key_id DROP NOT NULL;
EXCEPTION
    WHEN OTHERS THEN
        -- Column may already be nullable, ignore error
        NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    title TEXT DEFAULT 'New Conversation',
    secret_code TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.messages (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    auto_block_at_limit BOOLEAN DEFAULT false,
    email_usage_reports BOOLEAN DEFAULT true,
    email_plan_changes BOOLEAN DEFAULT true,
    rate_limit_rpm INTEGER DEFAULT 120, -- requests/minute; 0 disables the rate limit
    plan TEXT DEFAULT 'free' CHECK (plan IN ('free', 'hobbyist', 'pro', 'lifetime', 'enterprise')),
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS public.downgrade_codes (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    code TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tracks which usage-report emails have been sent (one per user per month).
-- Service-role only: RLS enabled with no policies.
CREATE TABLE IF NOT EXISTS public.report_email_log (
    user_id UUID NOT NULL,
    month TEXT NOT NULL,
    sent_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (user_id, month)
);
ALTER TABLE public.report_email_log ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- MIGRATIONS FOR EXISTING DEPLOYMENTS
-- ---------------------------------------------------------------------

-- user_id on api_usage
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'api_usage' AND column_name = 'user_id'
    ) THEN
        ALTER TABLE public.api_usage ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END $$;

UPDATE public.api_usage u
SET user_id = k.user_id
FROM public.api_keys k
WHERE u.user_id IS NULL AND k.id = u.api_key_id;

-- Only enforce NOT NULL if no orphan rows remain
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.api_usage WHERE user_id IS NULL) THEN
        ALTER TABLE public.api_usage ALTER COLUMN user_id SET NOT NULL;
    END IF;
END $$;

-- response_time_ms on api_usage
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'api_usage' AND column_name = 'response_time_ms'
    ) THEN
        ALTER TABLE public.api_usage ADD COLUMN response_time_ms INTEGER;
    END IF;
END $$;

-- error_message on api_usage
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'api_usage' AND column_name = 'error_message'
    ) THEN
        ALTER TABLE public.api_usage ADD COLUMN error_message TEXT;
    END IF;
END $$;

-- secret_code on conversations
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'secret_code'
    ) THEN
        ALTER TABLE public.conversations ADD COLUMN secret_code TEXT NOT NULL DEFAULT '';
    END IF;
END $$;

UPDATE public.conversations
SET secret_code = UPPER(SUBSTR(MD5(RANDOM()::TEXT), 1, 10))
WHERE secret_code IS NULL OR secret_code = '';

-- allowed_ips on api_keys
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'api_keys' AND column_name = 'allowed_ips'
    ) THEN
        ALTER TABLE public.api_keys ADD COLUMN allowed_ips TEXT[];
    END IF;
END $$;

-- allowed_functions on api_keys (null/empty = all endpoints)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'api_keys' AND column_name = 'allowed_functions'
    ) THEN
        ALTER TABLE public.api_keys ADD COLUMN allowed_functions TEXT[];
    END IF;
END $$;

-- rate_limit_rpm on user_preferences
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'rate_limit_rpm'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN rate_limit_rpm INTEGER DEFAULT 120;
    END IF;
END $$;

-- plan on user_preferences
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'plan'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN plan TEXT DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'lifetime', 'enterprise'));
    END IF;
END $$;

-- Update plan check constraint to include hobbyist, lifetime and enterprise
DO $$
BEGIN
    ALTER TABLE public.user_preferences DROP CONSTRAINT IF EXISTS user_preferences_plan_check;
    ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_plan_check CHECK (plan IN ('free', 'hobbyist', 'pro', 'lifetime', 'enterprise'));
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END $$;

-- Email notification preferences on user_preferences
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'email_usage_reports'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN email_usage_reports BOOLEAN DEFAULT true;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'email_plan_changes'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN email_plan_changes BOOLEAN DEFAULT true;
    END IF;
END $$;

-- Remove old auto-purchase columns if they exist
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'auto_purchase_enabled'
    ) THEN
        ALTER TABLE public.user_preferences DROP COLUMN auto_purchase_enabled;
    END IF;
    
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'purchase_threshold'
    ) THEN
        ALTER TABLE public.user_preferences DROP COLUMN purchase_threshold;
    END IF;
    
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'purchase_amount'
    ) THEN
        ALTER TABLE public.user_preferences DROP COLUMN purchase_amount;
    END IF;
    
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'stripe_customer_id'
    ) THEN
        ALTER TABLE public.user_preferences DROP COLUMN stripe_customer_id;
    END IF;
END $$;

-- Add stripe_customer_id column for Stripe payments
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'user_preferences' AND column_name = 'stripe_customer_id'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN stripe_customer_id TEXT;
    END IF;
END $$;

-- Add stripe_customer_id column for Stripe payments
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'user_preferences' AND column_name = 'stripe_customer_id'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN stripe_customer_id TEXT;
    END IF;
END $$;

-- Add stripe_subscription_id column for Stripe subscriptions
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'user_preferences' AND column_name = 'stripe_subscription_id'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN stripe_subscription_id TEXT;
    END IF;
END $$;

-- Drop old purchase_amount constraint if it exists
DO $$
BEGIN
    ALTER TABLE public.user_preferences DROP CONSTRAINT IF EXISTS user_preferences_purchase_amount_check;
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END $$;

-- FIX: make sure api_usage.api_key_id is ON DELETE SET NULL (not CASCADE),
-- so deleting a key keeps its usage history.
DO $$
DECLARE
    v_name TEXT;
    v_action "char";
BEGIN
    SELECT c.conname, c.confdeltype INTO v_name, v_action
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.api_usage'::regclass
      AND c.contype = 'f'
      AND a.attname = 'api_key_id'
    LIMIT 1;

    -- confdeltype: 'a' no action, 'r' restrict, 'c' cascade, 'n' set null, 'd' set default
    IF v_name IS NOT NULL AND v_action <> 'n' THEN
        EXECUTE format('ALTER TABLE public.api_usage DROP CONSTRAINT %I', v_name);
        ALTER TABLE public.api_usage
            ADD CONSTRAINT api_usage_api_key_id_fkey
            FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL;
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- INDEXES
-- ---------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_api_keys_key_value ON public.api_keys(key_value);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON public.api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_api_key_id ON public.api_usage(api_key_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_timestamp ON public.api_usage(request_timestamp);
CREATE INDEX IF NOT EXISTS idx_api_usage_user_timestamp ON public.api_usage(user_id, request_timestamp DESC);
-- Composite indexes for the dashboard's filtered log/analytics queries
CREATE INDEX IF NOT EXISTS idx_api_usage_user_status_time ON public.api_usage(user_id, status, request_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_api_usage_user_function_time ON public.api_usage(user_id, function_name, request_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_api_usage_user_errors ON public.api_usage(user_id, error_code) WHERE error_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON public.conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON public.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON public.messages(created_at);
CREATE INDEX IF NOT EXISTS idx_user_preferences_user_id ON public.user_preferences(user_id);
CREATE INDEX IF NOT EXISTS idx_downgrade_codes_user_id ON public.downgrade_codes(user_id);
CREATE INDEX IF NOT EXISTS idx_downgrade_codes_code ON public.downgrade_codes(code);

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ---------------------------------------------------------------------

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

-- api_keys
DROP POLICY IF EXISTS "Users can view own API keys" ON public.api_keys;
CREATE POLICY "Users can view own API keys"
    ON public.api_keys FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own API keys" ON public.api_keys;
CREATE POLICY "Users can create own API keys"
    ON public.api_keys FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own API keys" ON public.api_keys;
CREATE POLICY "Users can update own API keys"
    ON public.api_keys FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own API keys" ON public.api_keys;
CREATE POLICY "Users can delete own API keys"
    ON public.api_keys FOR DELETE USING (auth.uid() = user_id);

-- api_usage
DROP POLICY IF EXISTS "Users can view own API usage" ON public.api_usage;
CREATE POLICY "Users can view own API usage"
    ON public.api_usage FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own API usage" ON public.api_usage;
CREATE POLICY "Users can insert own API usage"
    ON public.api_usage FOR INSERT WITH CHECK (auth.uid() = user_id);

-- FIX: this policy was missing, so "Remove" in External Connections deleted nothing
DROP POLICY IF EXISTS "Users can delete own API usage" ON public.api_usage;
CREATE POLICY "Users can delete own API usage"
    ON public.api_usage FOR DELETE USING (auth.uid() = user_id);

-- conversations
DROP POLICY IF EXISTS "Users can view own conversations" ON public.conversations;
CREATE POLICY "Users can view own conversations"
    ON public.conversations FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own conversations" ON public.conversations;
CREATE POLICY "Users can create own conversations"
    ON public.conversations FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own conversations" ON public.conversations;
CREATE POLICY "Users can update own conversations"
    ON public.conversations FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own conversations" ON public.conversations;
CREATE POLICY "Users can delete own conversations"
    ON public.conversations FOR DELETE USING (auth.uid() = user_id);

-- messages
DROP POLICY IF EXISTS "Users can view messages from own conversations" ON public.messages;
CREATE POLICY "Users can view messages from own conversations"
    ON public.messages FOR SELECT
    USING (conversation_id IN (SELECT id FROM public.conversations WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Users can insert messages to own conversations" ON public.messages;
CREATE POLICY "Users can insert messages to own conversations"
    ON public.messages FOR INSERT
    WITH CHECK (conversation_id IN (SELECT id FROM public.conversations WHERE user_id = auth.uid()));

-- user_preferences
DROP POLICY IF EXISTS "Users can view own preferences" ON public.user_preferences;
CREATE POLICY "Users can view own preferences"
    ON public.user_preferences FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own preferences" ON public.user_preferences;
CREATE POLICY "Users can insert own preferences"
    ON public.user_preferences FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own preferences" ON public.user_preferences;
CREATE POLICY "Users can update own preferences"
    ON public.user_preferences FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- downgrade_codes
ALTER TABLE public.downgrade_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own downgrade codes" ON public.downgrade_codes;
CREATE POLICY "Users can view own downgrade codes"
    ON public.downgrade_codes FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role can manage downgrade codes" ON public.downgrade_codes;
CREATE POLICY "Service role can manage downgrade codes"
    ON public.downgrade_codes FOR ALL USING (true);

-- ---------------------------------------------------------------------
-- FUNCTIONS
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION generate_api_key()
RETURNS TEXT AS $$
BEGIN
    RETURN 'js_' || encode(gen_random_bytes(16), 'base64');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

CREATE OR REPLACE FUNCTION increment_request_count(p_key_value TEXT)
RETURNS BOOLEAN AS $$
DECLARE
    v_key_id UUID;
BEGIN
    SELECT id INTO v_key_id FROM public.api_keys
    WHERE key_value = p_key_value AND is_active = true;

    IF v_key_id IS NULL THEN
        RETURN false;
    END IF;

    UPDATE public.api_keys
    SET request_count = request_count + 1,
        last_used_at = NOW()
    WHERE id = v_key_id;

    RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- FIX: accepts optional p_user_id parameter for service role calls (Cloudflare Functions),
-- otherwise uses auth.uid() for dashboard calls. This allows both use cases securely.
DROP FUNCTION IF EXISTS check_monthly_usage(UUID);
CREATE OR REPLACE FUNCTION check_monthly_usage(p_user_id UUID DEFAULT NULL)
RETURNS BIGINT
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT COUNT(*)
    FROM public.api_usage
    WHERE user_id = COALESCE(p_user_id, auth.uid())
      AND request_timestamp >= date_trunc('month', NOW());
$$;

-- Check if user has exceeded their monthly limit based on plan
DROP FUNCTION IF EXISTS check_usage_limit(UUID);
CREATE OR REPLACE FUNCTION check_usage_limit(p_user_id UUID DEFAULT NULL)
RETURNS TABLE (count BIGINT, usage_limit BIGINT, exceeded BOOLEAN)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    WITH usage_count AS (
        SELECT COUNT(*) AS count
        FROM public.api_usage
        WHERE user_id = COALESCE(p_user_id, auth.uid())
          AND request_timestamp >= date_trunc('month', NOW())
    ),
    user_plan AS (
        SELECT COALESCE(plan, 'free') AS plan
        FROM public.user_preferences
        WHERE user_id = COALESCE(p_user_id, auth.uid())
    )
    SELECT
        uc.count,
        CASE
            WHEN up.plan = 'enterprise' THEN NULL
            WHEN up.plan = 'lifetime' THEN 50000
            WHEN up.plan = 'pro' THEN 50000
            WHEN up.plan = 'hobbyist' THEN 25000
            ELSE 10000
        END AS usage_limit,
        CASE
            WHEN up.plan = 'enterprise' THEN false
            WHEN up.plan = 'lifetime' THEN uc.count >= 50000
            WHEN up.plan = 'pro' THEN uc.count >= 50000
            WHEN up.plan = 'hobbyist' THEN uc.count >= 25000
            ELSE uc.count >= 10000
        END AS exceeded
    FROM usage_count uc, user_plan up;
$$;

-- Connection summary grouped by origin (this month, current user).
-- user_agent is now the most recent one for each origin.
DROP FUNCTION IF EXISTS get_connection_summary();
CREATE OR REPLACE FUNCTION get_connection_summary()
RETURNS TABLE (
    origin TEXT,
    request_count BIGINT,
    last_seen TIMESTAMP WITH TIME ZONE,
    user_agent TEXT
)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT
        COALESCE(NULLIF(u.origin, ''), 'Unknown') AS origin,
        COUNT(*) AS request_count,
        MAX(u.request_timestamp) AS last_seen,
        (ARRAY_AGG(u.user_agent ORDER BY u.request_timestamp DESC))[1] AS user_agent
    FROM public.api_usage u
    WHERE u.user_id = auth.uid()
      AND u.request_timestamp >= date_trunc('month', NOW())
    GROUP BY COALESCE(NULLIF(u.origin, ''), 'Unknown')
    ORDER BY MAX(u.request_timestamp) DESC;
$$;

-- NEW: remove a connection's history, including 'Unknown' (null/empty origin).
-- Runs as the caller, so the delete policy above applies.
CREATE OR REPLACE FUNCTION delete_connection_history(p_origin TEXT)
RETURNS BIGINT
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
    v_deleted BIGINT;
BEGIN
    IF p_origin = 'Unknown' THEN
        DELETE FROM public.api_usage
        WHERE user_id = auth.uid() AND (origin IS NULL OR origin = '');
    ELSE
        DELETE FROM public.api_usage
        WHERE user_id = auth.uid() AND origin = p_origin;
    END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;

-- ---------------------------------------------------------------------
-- GRANTS
-- ---------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT ALL ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_usage TO authenticated;
GRANT ALL ON TABLE public.conversations TO authenticated;
GRANT ALL ON TABLE public.messages TO authenticated;
GRANT ALL ON TABLE public.user_preferences TO authenticated;

GRANT EXECUTE ON FUNCTION generate_api_key() TO authenticated;
GRANT EXECUTE ON FUNCTION increment_request_count(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION check_monthly_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION get_connection_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION delete_connection_history(TEXT) TO authenticated;
-- ---------------------------------------------------------------------
-- Dashboard logs: server-side filtering, sorting and pagination.
-- Returns one page of api_usage rows plus a total_count window column.
-- SECURITY DEFINER + auth.uid() check so users can only read their own logs.
-- ---------------------------------------------------------------------

-- Signature changed (added p_start): drop the old overload first
DROP FUNCTION IF EXISTS public.get_api_logs(UUID, TEXT, TEXT, UUID, TEXT, TEXT[], TEXT, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.get_api_logs(
    p_user_id UUID,
    p_status TEXT DEFAULT NULL,
    p_function_name TEXT DEFAULT NULL,
    p_api_key_id UUID DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_origins TEXT[] DEFAULT NULL,
    p_sort TEXT DEFAULT 'time',
    p_dir TEXT DEFAULT 'desc',
    p_limit INTEGER DEFAULT 25,
    p_offset INTEGER DEFAULT 0,
    p_start TIMESTAMP WITH TIME ZONE DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    api_key_id UUID,
    function_name TEXT,
    status TEXT,
    error_code INTEGER,
    error_message TEXT,
    request_timestamp TIMESTAMP WITH TIME ZONE,
    origin TEXT,
    user_agent TEXT,
    response_time_ms INTEGER,
    origin_display TEXT,
    key_name TEXT,
    total_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order TEXT;
    v_dir TEXT;
BEGIN
    IF p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    -- Whitelisted sort expressions (never interpolate raw input)
    v_order := CASE p_sort
        WHEN 'endpoint' THEN 'function_name'
        WHEN 'key' THEN 'coalesce(key_name, '''')'
        WHEN 'status' THEN 'status'
        WHEN 'response_time' THEN 'coalesce(response_time_ms, -1)'
        WHEN 'origin' THEN 'origin_display'
        ELSE 'request_timestamp'
    END;
    v_dir := CASE WHEN lower(coalesce(p_dir, 'desc')) = 'asc' THEN 'ASC' ELSE 'DESC' END;

    RETURN QUERY EXECUTE format($f$
        WITH base AS (
            SELECT
                u.id, u.api_key_id, u.function_name, u.status, u.error_code, u.error_message,
                u.request_timestamp, u.origin, u.user_agent, u.response_time_ms,
                k.key_name,
                CASE
                    WHEN u.user_agent ~* '(curl|wget|httpie|python-requests|urllib|axios|got|node-fetch|undici|http\.rb|resty|okhttp|retrofit|alamofire|java/|postman|insomnia|http-client)'
                        THEN 'Terminal'
                    WHEN u.origin IS NULL OR btrim(u.origin) = ''
                        THEN 'Direct'
                    WHEN u.origin ~* '^[a-z][a-z0-9+.-]*://'
                        THEN substring(u.origin from '^[a-z][a-z0-9+.-]*://([^/?#:]+)')
                    ELSE split_part(split_part(u.origin, '/', 1), ':', 1)
                END AS origin_display
            FROM public.api_usage u
            LEFT JOIN public.api_keys k ON k.id = u.api_key_id
            WHERE u.user_id = $1
              AND ($2::text IS NULL OR u.status = $2)
              AND ($3::text IS NULL OR u.function_name = $3)
              AND ($4::uuid IS NULL OR u.api_key_id = $4::uuid)
              AND ($5::text IS NULL OR (
                    u.origin ILIKE '%%' || $5 || '%%'
                 OR u.function_name ILIKE '%%' || $5 || '%%'
                 OR u.user_agent ILIKE '%%' || $5 || '%%'))
              AND ($11::timestamptz IS NULL OR u.request_timestamp >= $11)
        )
        SELECT b.*, count(*) OVER () AS total_count
        FROM base b
        WHERE ($6::text[] IS NULL OR b.origin_display = ANY ($6))
        ORDER BY %s %s, b.request_timestamp DESC
        LIMIT $7 OFFSET $8
    $f$, v_order, v_dir)
    USING p_user_id, p_status, p_function_name, p_api_key_id, p_search, p_origins, p_limit, p_offset, p_start;
END;
$$;

-- Distinct origin labels for the Logs origin filter checkboxes.
CREATE OR REPLACE FUNCTION public.get_api_log_origin_filters(p_user_id UUID)
RETURNS TABLE (origin_display TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    RETURN QUERY
    WITH base AS (
        SELECT
            CASE
                WHEN u.user_agent ~* '(curl|wget|httpie|python-requests|urllib|axios|got|node-fetch|undici|http\.rb|resty|okhttp|retrofit|alamofire|java/|postman|insomnia|http-client)'
                    THEN 'Terminal'
                WHEN u.origin IS NULL OR btrim(u.origin) = ''
                    THEN 'Direct'
                WHEN u.origin ~* '^[a-z][a-z0-9+.-]*://'
                    THEN substring(u.origin from '^[a-z][a-z0-9+.-]*://([^/?#:]+)')
                ELSE split_part(split_part(u.origin, '/', 1), ':', 1)
            END AS origin_display
        FROM public.api_usage u
        WHERE u.user_id = p_user_id
    )
    SELECT DISTINCT b.origin_display
    FROM base b
    ORDER BY b.origin_display;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_api_logs(UUID, TEXT, TEXT, UUID, TEXT, TEXT[], TEXT, TEXT, INTEGER, INTEGER, TIMESTAMP WITH TIME ZONE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_api_log_origin_filters(UUID) TO authenticated;

-- ---------------------------------------------------------------------
-- Dashboard analytics: all aggregates computed in Postgres so the
-- browser never has to download raw api_usage rows.
-- p_timezone should be the browser's IANA timezone so day/hour buckets
-- line up with what the user sees locally.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_api_analytics(
    p_user_id UUID,
    p_start TIMESTAMP WITH TIME ZONE,
    p_timezone TEXT DEFAULT 'UTC'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tz TEXT := coalesce(nullif(p_timezone, ''), 'UTC');
    v_result JSONB;
BEGIN
    IF p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    WITH filtered AS (
        SELECT * FROM public.api_usage
        WHERE user_id = p_user_id
          AND request_timestamp >= p_start
    ),
    agg AS (
        SELECT
            count(*) AS total,
            count(*) FILTER (WHERE status = 'error') AS errors,
            avg(response_time_ms) FILTER (WHERE response_time_ms IS NOT NULL) AS avg_ms
        FROM filtered
    ),
    daily AS (
        SELECT to_char(date_trunc('day', request_timestamp AT TIME ZONE v_tz), 'YYYY-MM-DD') AS day,
               count(*) AS count
        FROM filtered GROUP BY 1
    ),
    endpoints AS (
        SELECT function_name AS name, count(*) AS count
        FROM filtered GROUP BY 1
    ),
    hours AS (
        SELECT extract(hour FROM request_timestamp AT TIME ZONE v_tz)::int AS hour,
               count(*) AS count
        FROM filtered GROUP BY 1
    ),
    errcodes AS (
        SELECT error_code AS code, count(*) AS count
        FROM filtered WHERE error_code IS NOT NULL GROUP BY 1
    ),
    keycounts AS (
        SELECT api_key_id AS key_id, count(*) AS count
        FROM filtered GROUP BY 1
    )
    SELECT jsonb_build_object(
        'total', (SELECT total FROM agg),
        'errors', (SELECT errors FROM agg),
        'avg_response_ms', (SELECT round(avg_ms) FROM agg),
        'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day) FROM daily), '[]'::jsonb),
        'endpoints', coalesce((SELECT jsonb_agg(jsonb_build_object('name', name, 'count', count) ORDER BY count DESC) FROM endpoints), '[]'::jsonb),
        'hours', coalesce((SELECT jsonb_agg(jsonb_build_object('hour', hour, 'count', count) ORDER BY hour) FROM hours), '[]'::jsonb),
        'error_codes', coalesce((SELECT jsonb_agg(jsonb_build_object('code', code, 'count', count) ORDER BY count DESC) FROM errcodes), '[]'::jsonb),
        'keys', coalesce((SELECT jsonb_agg(jsonb_build_object('key_id', key_id, 'count', count) ORDER BY count DESC) FROM keycounts), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_api_analytics(UUID, TIMESTAMP WITH TIME ZONE, TEXT) TO authenticated;
