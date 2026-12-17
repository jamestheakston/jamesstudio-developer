-- Create api_keys table to store API keys for each user
CREATE TABLE IF NOT EXISTS public.api_keys (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    key_name TEXT NOT NULL,
    key_value TEXT UNIQUE NOT NULL,
    key_type TEXT DEFAULT 'Development' CHECK (key_type IN ('Development', 'Production')),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_used_at TIMESTAMP WITH TIME ZONE,
    request_count INTEGER DEFAULT 0
);

-- Create usage tracking table
CREATE TABLE IF NOT EXISTS public.api_usage (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    api_key_id UUID REFERENCES public.api_keys(id) ON DELETE CASCADE NOT NULL,
    function_name TEXT NOT NULL,
    status TEXT DEFAULT 'success' CHECK (status IN ('success', 'error')),
    error_code INTEGER,
    request_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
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
CREATE POLICY "Users can view own API keys"
    ON public.api_keys FOR SELECT
    USING (auth.uid() = user_id);

-- Users can insert their own keys
CREATE POLICY "Users can create own API keys"
    ON public.api_keys FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Users can update their own keys
CREATE POLICY "Users can update own API keys"
    ON public.api_keys FOR UPDATE
    USING (auth.uid() = user_id);

-- Users can delete their own keys
CREATE POLICY "Users can delete own API keys"
    ON public.api_keys FOR DELETE
    USING (auth.uid() = user_id);

-- RLS policies for api_usage
-- Users can view their own usage
CREATE POLICY "Users can view own API usage"
    ON public.api_usage FOR SELECT
    USING (
        api_key_id IN (
            SELECT id FROM public.api_keys WHERE user_id = auth.uid()
        )
    );

-- Users can insert usage for their own keys
CREATE POLICY "Users can insert own API usage"
    ON public.api_usage FOR INSERT
    WITH CHECK (
        api_key_id IN (
            SELECT id FROM public.api_keys WHERE user_id = auth.uid()
        )
    );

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

-- Grant execute permissions to authenticated users
GRANT EXECUTE ON FUNCTION generate_api_key() TO authenticated;
GRANT EXECUTE ON FUNCTION increment_request_count(TEXT) TO authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_usage TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.api_keys_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.api_usage_id_seq TO authenticated;
