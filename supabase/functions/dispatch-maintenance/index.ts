type PushJob = { id: number; token: string; attempts: number; expires_at: string };
type PushResult = 'sent' | 'retry' | 'invalid_token' | 'failed';
type PushTicket = { status: 'ok' | 'error'; details?: { error?: string } };

async function isAuthorized(request: Request) {
  const expected = Deno.env.get('DISPATCH_CRON_SECRET');
  const actual = request.headers.get('x-dispatch-secret');
  if (!expected || !actual) return false;
  const encode = new TextEncoder();
  const [left, right] = await Promise.all([expected, actual].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(value))),
  ));
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0;
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: serviceKey!, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${name} returned ${response.status}`);
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

async function sendOffers(jobs: PushJob[]): Promise<PushResult[]> {
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(jobs.map((job) => ({
        to: job.token,
        title: 'New MineX work offer',
        body: 'Open MineX Field to review the offer.',
        channelId: 'work-offers',
        expiration: Math.floor(Date.parse(job.expires_at) / 1000),
        priority: 'high',
        sound: 'default',
        data: { kind: 'mine-work-offer' },
      }))),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      console.warn('Expo push request failed', response.status);
      return jobs.map(() => response.status >= 500 || response.status === 429 ? 'retry' : 'failed');
    }
    const { data } = await response.json() as { data?: PushTicket[] };
    return jobs.map((_, index) => {
      const ticket = data?.[index];
      if (ticket?.status === 'ok') return 'sent';
      if (ticket?.details?.error === 'DeviceNotRegistered') return 'invalid_token';
      if (!ticket || ticket.details?.error === 'MessageRateExceeded') return 'retry';
      console.warn('Expo push rejected a message', ticket.details?.error);
      return 'failed';
    });
  } catch {
    return jobs.map(() => 'retry');
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (!await isAuthorized(request)) return new Response(null, { status: 401 });
  try {
    await rpc('sweep_dispatch_timeouts');
    const jobs = await rpc<PushJob[]>('claim_dispatch_push');
    if (jobs.length) {
      const results = await sendOffers(jobs);
      // Keep the number of simultaneous DB requests bounded.
      for (let start = 0; start < jobs.length; start += 10) {
        await Promise.all(jobs.slice(start, start + 10).map((job, index) =>
          rpc('finish_dispatch_push', { p_job: job.id, p_attempt: job.attempts, p_result: results[start + index] }),
        ));
      }
    }
    return Response.json({ processed: jobs.length });
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Dispatch maintenance failed');
    return Response.json({ error: 'Dispatch maintenance failed' }, { status: 500 });
  }
});
