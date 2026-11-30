import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { verifyTotp } from '@/lib/mfa/totp';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/mfa/disable
 * Verifies a TOTP code (or backup code) and disables MFA on the profile.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { code?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { code } = body;
  if (!code) {
    return NextResponse.json({ error: 'Verification code is required' }, { status: 400 });
  }

  // Fetch current MFA secret and backup codes
  const { data: profile, error: fetchError } = await supabase
    .from('profiles')
    .select('mfa_secret, mfa_backup_codes, mfa_enabled')
    .eq('id', user.id)
    .maybeSingle();

  if (fetchError || !profile || !profile.mfa_enabled) {
    return NextResponse.json({ error: 'MFA not enabled for this user' }, { status: 400 });
  }

  const normalizedCode = String(code).trim().toUpperCase();

  // First try TOTP verification
  let isValid = false;
  if (profile.mfa_secret) {
    isValid = await verifyTotp(profile.mfa_secret, normalizedCode);
  }

  // If TOTP fails, try backup codes
  if (!isValid && profile.mfa_backup_codes) {
    const backupCodes = profile.mfa_backup_codes as string[];
    const idx = backupCodes.findIndex((c) => c === normalizedCode);
    if (idx !== -1) {
      isValid = true;
      // Remove the used backup code
      const remainingCodes = backupCodes.filter((_, i) => i !== idx);
      await supabase
        .from('profiles')
        .update({ mfa_backup_codes: remainingCodes })
        .eq('id', user.id);
    }
  }

  if (!isValid) {
    return NextResponse.json({ error: 'Invalid verification code' }, { status: 400 });
  }

  // Disable MFA
  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      mfa_enabled: false,
      mfa_secret: null,
      mfa_backup_codes: null,
    })
    .eq('id', user.id);

  if (updateError) {
    return NextResponse.json({ error: 'Failed to disable MFA' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}