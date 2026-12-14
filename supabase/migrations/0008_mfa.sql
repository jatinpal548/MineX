-- 0008_mfa.sql — Free-tier TOTP Multi-Factor Authentication
--
-- Adds columns to `profiles` to support authenticator-app (TOTP) MFA
-- without requiring Supabase's paid tier.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_secret text,
  ADD COLUMN IF NOT EXISTS mfa_backup_codes text[];

-- RLS policy: users can update their own MFA settings
CREATE POLICY "Users can update their own mfa settings"
  ON public.profiles
  FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());