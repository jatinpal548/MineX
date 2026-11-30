import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { generateTotpSecret, buildOtpAuthUri } from '@/lib/mfa/totp';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/mfa/generate
 * Generates a new TOTP secret and QR code URI for the logged-in user.
 * The secret is returned so the client can display the QR code and manual key,
 * but it is not saved to the profile until verified via /api/auth/mfa/enable.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const secret = generateTotpSecret();
  const otpauth = buildOtpAuthUri(secret, user.email ?? user.id, 'MineX Command');

  return NextResponse.json({ secret, otpauth });
}
