-- Add restriction columns to api_keys table
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS restriction_mode TEXT DEFAULT 'unrestricted' CHECK (restriction_mode IN ('unrestricted', 'restricted'));
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS allowed_origins TEXT[];

-- Update update policy to allow restriction_mode changes
DROP POLICY IF EXISTS "Users can update own API keys" ON public.api_keys;
CREATE POLICY "Users can update own API keys"
    ON public.api_keys FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
