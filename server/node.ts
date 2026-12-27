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
 * Adapt the app's `fetch` for @hono/node-server.
 *
 * Sign-in rate limiting is per client IP. On plain Node the only address that cannot be forged
 * is the socket's, so unless a proxy header is configured (CLIENT_IP_HEADER) the socket address
 * is stamped on the request, replacing anything the client sent under that name.
 */
export function nodeFetch(fetch: Fetch, proxyHeaderConfigured: boolean): NodeFetch {
  if (proxyHeaderConfigured) return (request, env) => fetch(request, env);
  return (request, env) => {
    const headers = new Headers(request.headers);
    const address = env?.incoming?.socket?.remoteAddress;
    if (address) headers.set(SOCKET_IP_HEADER, address);
    else headers.delete(SOCKET_IP_HEADER);
    return fetch(new Request(request, { headers }), env);
  };
}
