// Emulates the measured network distance to the hosted Supabase project (~40 ms RTT from the
// development machine, measured 2026-12-14) in front of the local stack, so benchmarks of the legacy
// and the rebuilt app include realistic round-trip costs instead of 1 ms loopback.
//
//   node apps/command/bench/latency-proxy.mjs [listenPort=54331] [target=127.0.0.1:54321] [oneWayMs=20]
//
// TCP-level, so HTTP, keep-alive and the realtime WebSocket all pass through unchanged.
import net from 'node:net';

const [listenPort = '54331', target = '127.0.0.1:54321', oneWay = '20'] = process.argv.slice(2);
const [host, port] = target.split(':');
const delay = Number(oneWay);

function delayedPipe(from, to) {
  // Preserve ordering: each chunk is released `delay` ms after it arrived.
  from.on('data', (chunk) => {
    setTimeout(() => {
      if (!to.destroyed) to.write(chunk);
    }, delay);
  });
  from.on('end', () => setTimeout(() => to.end(), delay));
  from.on('error', () => to.destroy());
}

net
  .createServer((client) => {
    const upstream = net.connect(Number(port), host);
    delayedPipe(client, upstream);
    delayedPipe(upstream, client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  })
  .listen(Number(listenPort), '127.0.0.1', () => {
    console.log(`latency proxy :${listenPort} -> ${target} (+${delay} ms each way)`);
  });
