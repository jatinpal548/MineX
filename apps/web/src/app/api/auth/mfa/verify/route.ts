import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { verifyTotp } from '@/lib/mfa/totp';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/mfa/verify
 * Checks if MFA is required for an email, or verifies a TOTP code / backup code
 * during the sign-in flow.
 */
export async function POST(request: Request) {
  let body: { email?: string; code?: string; userId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { email, code, userId } = body;

  const supabase = await createClient();

  // Mode 1: Pre-check if email requires MFA
  if (email && !code) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('mfa_enabled, id')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle();

    return NextResponse.json({
      mfaRequired: Boolean(profile?.mfa_enabled),
      userId: profile?.id ?? null,
    });
  }

  // Mode 2: Verify code for a logged in session or specific user
  if (code) {
    // If we have an active session, use the session user's ID
    const { data: { user } } = await supabase.auth.getUser();
    const targetId = user?.id || userId;

    if (!targetId) {
      return NextResponse.json({ error: 'User session or ID required' }, { status: 400 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('mfa_secret, mfa_backup_codes, mfa_enabled')
      .eq('id', targetId)
      .maybeSingle();

    if (!profile || !profile.mfa_enabled) {
      return NextResponse.json({ verified: true, mfaRequired: false });
    }

    const normalizedCode = String(code).trim().toUpperCase();

    // 1. Try TOTP code
    if (profile.mfa_secret) {
      const isValidTotp = await verifyTotp(profile.mfa_secret, normalizedCode);
      if (isValidTotp) {
        return NextResponse.json({ verified: true });
      }
    }

    // 2. Try Backup codes
    if (profile.mfa_backup_codes) {
      const backupCodes = profile.mfa_backup_codes as string[];
      const idx = backupCodes.findIndex((c) => c === normalizedCode);
      if (idx !== -1) {
        // Consume backup code
        const remaining = backupCodes.filter((_, i) => i !== idx);
        await supabase
          .from('profiles')
          .update({ mfa_backup_codes: remaining })
          .eq('id', targetId);

        return NextResponse.json({ verified: true, backupCodeUsed: true, remainingBackupCodes: remaining.length });
      }
    }

    return NextResponse.json({ error: 'Invalid authenticator code or backup code' }, { status: 400 });
  }

  return NextResponse.json({ error: 'Invalid request params' }, { status: 400 });
}
