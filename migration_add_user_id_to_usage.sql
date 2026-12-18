-- Add user_id column to api_usage table to track usage even when keys are deleted
-- This allows showing total usage even after API keys are deleted

-- Add the column
ALTER TABLE public.api_usage ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Update existing records to have user_id based on their api_key
UPDATE public.api_usage
SET user_id = (SELECT user_id FROM public.api_keys WHERE public.api_keys.id = public.api_usage.api_key_id)
WHERE user_id IS NULL;

-- Update RLS policy to allow users to view their own usage directly
DROP POLICY IF EXISTS "Users can view own API usage" ON public.api_usage;
CREATE POLICY "Users can view own API usage"
    ON public.api_usage FOR SELECT
    USING (auth.uid() = user_id);

-- Update insert policy to set user_id
DROP POLICY IF EXISTS "Users can insert own API usage" ON public.api_usage;
CREATE POLICY "Users can insert own API usage"
    ON public.api_usage FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Set NOT NULL constraint after updating existing records
ALTER TABLE public.api_usage ALTER COLUMN user_id SET NOT NULL;
