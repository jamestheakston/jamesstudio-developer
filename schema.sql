-- Create api_keys table to store API keys for each user
CREATE TABLE IF NOT EXISTS public.api_keys (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    key_name TEXT NOT NULL,
    key_value TEXT UNIQUE NOT NULL,
    key_type TEXT DEFAULT 'Development' CHECK (key_type IN ('Development', 'Production')),
    is_active BOOLEAN DEFAULT true,
    restriction_mode TEXT DEFAULT 'unrestricted' CHECK (restriction_mode IN ('unrestricted', 'restricted')),
    allowed_origins TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_used_at TIMESTAMP WITH TIME ZONE,
    request_count INTEGER DEFAULT 0
);

-- Create usage tracking table
CREATE TABLE IF NOT EXISTS public.api_usage (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    api_key_id UUID REFERENCES public.api_keys(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    function_name TEXT NOT NULL,
    status TEXT DEFAULT 'success' CHECK (status IN ('success', 'error')),
    error_code INTEGER,
    request_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    origin TEXT,
    user_agent TEXT,
    response_time_ms INTEGER
);

-- Create index for faster lookups by key value
CREATE INDEX IF NOT EXISTS idx_api_keys_key_value ON public.api_keys(key_value);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON public.api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_api_key_id ON public.api_usage(api_key_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_timestamp ON public.api_usage(request_timestamp);

-- Enable Row Level Security (RLS)
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_usage ENABLE ROW LEVEL SECURITY;

-- RLS policies for api_keys
-- Users can only see their own keys
DROP POLICY IF EXISTS "Users can view own API keys" ON public.api_keys;
CREATE POLICY "Users can view own API keys"
    ON public.api_keys FOR SELECT
    USING (auth.uid() = user_id);

-- Users can insert their own keys
DROP POLICY IF EXISTS "Users can create own API keys" ON public.api_keys;
CREATE POLICY "Users can create own API keys"
    ON public.api_keys FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Users can update their own keys
DROP POLICY IF EXISTS "Users can update own API keys" ON public.api_keys;
CREATE POLICY "Users can update own API keys"
    ON public.api_keys FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Users can delete their own keys
DROP POLICY IF EXISTS "Users can delete own API keys" ON public.api_keys;
CREATE POLICY "Users can delete own API keys"
    ON public.api_keys FOR DELETE
    USING (auth.uid() = user_id);

-- RLS policies for api_usage
-- Users can view their own usage
DROP POLICY IF EXISTS "Users can view own API usage" ON public.api_usage;
CREATE POLICY "Users can view own API usage"
    ON public.api_usage FOR SELECT
    USING (auth.uid() = user_id);

-- Users can insert usage for their own keys
DROP POLICY IF EXISTS "Users can insert own API usage" ON public.api_usage;
CREATE POLICY "Users can insert own API usage"
    ON public.api_usage FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Function to generate a random API key
CREATE OR REPLACE FUNCTION generate_api_key()
RETURNS TEXT AS $$
BEGIN
    RETURN 'js_' || encode(gen_random_bytes(16), 'base64');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to increment request count for an API key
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get connection summary grouped by origin
CREATE OR REPLACE FUNCTION get_connection_summary()
RETURNS TABLE (
    origin TEXT,
    request_count BIGINT,
    last_seen TIMESTAMP WITH TIME ZONE,
    user_agent TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        COALESCE(u.origin, 'Unknown') as origin,
        COUNT(*) as request_count,
        MAX(u.request_timestamp) as last_seen,
        (ARRAY_AGG(u.user_agent))[1] as user_agent
    FROM public.api_usage u
    WHERE u.user_id = auth.uid()
    AND u.request_timestamp >= date_trunc('month', NOW())
    GROUP BY COALESCE(u.origin, 'Unknown')
    ORDER BY last_seen DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check monthly usage count for rate limiting
CREATE OR REPLACE FUNCTION check_monthly_usage(p_user_id UUID)
RETURNS BIGINT AS $$
DECLARE
    v_usage_count BIGINT;
BEGIN
    SELECT COUNT(*) INTO v_usage_count
    FROM public.api_usage
    WHERE user_id = p_user_id
    AND request_timestamp >= date_trunc('month', NOW());
    
    RETURN v_usage_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission
GRANT EXECUTE ON FUNCTION check_monthly_usage(UUID) TO authenticated;

-- Create conversations table for AI chat
CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    title TEXT DEFAULT 'New Conversation',
    secret_code TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create messages table for conversation history
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for conversations and messages
CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON public.conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON public.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON public.messages(created_at);

-- Enable RLS for conversations and messages
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- RLS policies for conversations
DROP POLICY IF EXISTS "Users can view own conversations" ON public.conversations;
CREATE POLICY "Users can view own conversations"
    ON public.conversations FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own conversations" ON public.conversations;
CREATE POLICY "Users can create own conversations"
    ON public.conversations FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own conversations" ON public.conversations;
CREATE POLICY "Users can update own conversations"
    ON public.conversations FOR UPDATE
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own conversations" ON public.conversations;
CREATE POLICY "Users can delete own conversations"
    ON public.conversations FOR DELETE
    USING (auth.uid() = user_id);

-- RLS policies for messages
DROP POLICY IF EXISTS "Users can view messages from own conversations" ON public.messages;
CREATE POLICY "Users can view messages from own conversations"
    ON public.messages FOR SELECT
    USING (
        conversation_id IN (
            SELECT id FROM public.conversations WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Users can insert messages to own conversations" ON public.messages;
CREATE POLICY "Users can insert messages to own conversations"
    ON public.messages FOR INSERT
    WITH CHECK (
        conversation_id IN (
            SELECT id FROM public.conversations WHERE user_id = auth.uid()
        )
    );

-- Grant permissions
GRANT ALL ON TABLE public.conversations TO authenticated;
GRANT ALL ON TABLE public.messages TO authenticated;

-- Grant execute permissions to authenticated users
GRANT EXECUTE ON FUNCTION generate_api_key() TO authenticated;
GRANT EXECUTE ON FUNCTION increment_request_count(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION get_connection_summary() TO authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_usage TO authenticated;

-- IMPORTANT: Run this migration to add secret_code column to existing conversations table
-- This is safe to run even if the column already exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'conversations'
        AND column_name = 'secret_code'
    ) THEN
        ALTER TABLE public.conversations ADD COLUMN secret_code TEXT NOT NULL DEFAULT '';
    END IF;
END $$;

-- Update secret_code for existing conversations if NULL
UPDATE public.conversations SET secret_code = UPPER(SUBSTR(MD5(RANDOM()::TEXT), 1, 10)) WHERE secret_code IS NULL OR secret_code = '';
ALTER TABLE public.conversations ALTER COLUMN secret_code SET NOT NULL;

-- IMPORTANT: Migration to add user_id column to api_usage for existing deployments
-- This is safe to run even if the column already exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'api_usage'
        AND column_name = 'user_id'
    ) THEN
        ALTER TABLE public.api_usage ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- Update existing records to have user_id based on their api_key
UPDATE public.api_usage
SET user_id = (SELECT user_id FROM public.api_keys WHERE public.api_keys.id = public.api_usage.api_key_id)
WHERE user_id IS NULL;

-- Set NOT NULL constraint after updating existing records
ALTER TABLE public.api_usage ALTER COLUMN user_id SET NOT NULL;

-- IMPORTANT: Migration to add response_time_ms column for analytics
-- This is safe to run even if the column already exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'api_usage'
        AND column_name = 'response_time_ms'
    ) THEN
        ALTER TABLE public.api_usage ADD COLUMN response_time_ms INTEGER;
    END IF;
END $$;

-- Create user_preferences table for account settings
CREATE TABLE IF NOT EXISTS public.user_preferences (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    auto_block_at_limit BOOLEAN DEFAULT false,
    renews_remaining INTEGER DEFAULT 3,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (user_id)
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_user_preferences_user_id ON public.user_preferences(user_id);

-- Enable RLS
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

-- RLS policies
DROP POLICY IF EXISTS "Users can view own preferences" ON public.user_preferences;
CREATE POLICY "Users can view own preferences"
    ON public.user_preferences FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own preferences" ON public.user_preferences;
CREATE POLICY "Users can insert own preferences"
    ON public.user_preferences FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own preferences" ON public.user_preferences;
CREATE POLICY "Users can update own preferences"
    ON public.user_preferences FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Grant permissions
GRANT ALL ON TABLE public.user_preferences TO authenticated;
