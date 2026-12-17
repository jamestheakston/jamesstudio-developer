-- Run this in Supabase SQL Editor to add the secret_code column
-- This is required for the ai_chat function to work

ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS secret_code TEXT NOT NULL DEFAULT '';
