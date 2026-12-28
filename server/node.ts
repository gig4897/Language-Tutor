/** Helpers for the plain-Node entrypoints (dev.ts, selfhost.ts, migrate.ts). */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Http2Bindings, HttpBindings } from '@hono/node-server';
import { SOCKET_IP_HEADER } from './env';

/** Load .env.local / .env when present. Variables that are already set win. */
export function loadLocalEnv(): void {
  for (const name of ['.env.local', '.env']) {
    const path = fileURLToPath(new URL(`../${name}`, import.meta.url));
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

type Fetch = (request: Request, env?: unknown) => Response | Promise<Response>;
type NodeFetch = (
  request: Request,
  env: HttpBindings | Http2Bindings,
) => Response | Promise<Response>;

/**
 * Whether a connection comes from this machine or a private network: the only places a reverse
 * proxy of your own can be. (Tailscale's 100.64.0.0/10 is deliberately not included: those are
 * other devices, not a proxy.)
 */
export function isLocalPeer(address: string | undefined): boolean {
  if (!address) return false;
  let ip = address.toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7); // IPv4 reaching an IPv6 socket
  if (ip === '::1') return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  // IPv6 unique local addresses, fc00::/7.
  return /^f[cd][0-9a-f]{2}:/.test(ip);
}

/**
 * Adapt the app's `fetch` for @hono/node-server, making sure the header the app reads the
 * visitor's address from (for the per-address flood limit) holds something a visitor cannot
 * choose.
 *
 *  - No proxy header configured: the connection's own address is stamped on the request.
 *  - CLIENT_IP_HEADER configured: the header is believed only when the connection comes from a
 *    loopback or private address, which is where your own reverse proxy is. Anyone connecting
 *    directly from elsewhere gets the connection's address instead of the header they sent.
 *
 * @param clientIpHeader the configured CLIENT_IP_HEADER, if any
 */
export function nodeFetch(fetch: Fetch, clientIpHeader?: string): NodeFetch {
  const proxyHeader = clientIpHeader?.trim().toLowerCase() || undefined;
  const header = proxyHeader ?? SOCKET_IP_HEADER;
  return (request, env) => {
    const address = env?.incoming?.socket?.remoteAddress;
    if (proxyHeader && isLocalPeer(address) && request.headers.has(proxyHeader))
      return fetch(request, env);
    const headers = new Headers(request.headers);
    if (address) headers.set(header, address);
    else headers.delete(header);
    return fetch(new Request(request, { headers }), env);
  };
}
