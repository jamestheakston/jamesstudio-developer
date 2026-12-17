-- Migration: Add secret_code column to conversations table
-- Run this in Supabase SQL Editor if the conversations table already exists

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
