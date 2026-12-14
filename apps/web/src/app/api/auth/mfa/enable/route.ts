import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { verifyTotp } from '@/lib/mfa/totp';
import { randomBytes } from 'crypto';

export const dynamic = 'force-dynamic';

function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    codes.push(randomBytes(4).toString('hex').toUpperCase());
  }
  return codes;
}

/**
 * POST /api/auth/mfa/enable
 * Verifies a TOTP code against a secret, and if valid, saves the secret,
 * backup codes, and sets mfa_enabled = true on the user's profile.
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

  let body: { secret?: string; code?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { secret, code } = body;
  if (!secret || !code) {
    return NextResponse.json({ error: 'Secret and verification code are required' }, { status: 400 });
  }

  const isValid = await verifyTotp(secret, code);
  if (!isValid) {
    return NextResponse.json({ error: 'Invalid verification code' }, { status: 400 });
  }

  const backupCodes = generateBackupCodes();

  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      mfa_enabled: true,
      mfa_secret: secret,
      mfa_backup_codes: backupCodes,
    })
    .eq('id', user.id);

  if (updateError) {
    return NextResponse.json({ error: 'Failed to update profile MFA status' }, { status: 500 });
  }

  return NextResponse.json({ success: true, backupCodes });
}
