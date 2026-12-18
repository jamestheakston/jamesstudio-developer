-- Add origin and user_agent columns to api_usage table
ALTER TABLE public.api_usage ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE public.api_usage ADD COLUMN IF NOT EXISTS user_agent TEXT;
