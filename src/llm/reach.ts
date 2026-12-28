/**
 * Reaching the endpoint: classify where a URL lives, and make the request the way the browser
 * needs for that place.
 *
 * Chrome's Local Network Access (permission prompt since Chrome 142) gates requests from a public
 * page to the loopback or local address space behind two permissions, `loopback-network` and
 * `local-network`. Declaring `targetAddressSpace` on the fetch tells Chrome before DNS resolution
 * that an http:// URL is local, which is what exempts it from mixed-content blocking. If the
 * declared space turns out wrong Chrome fails the request, and browsers that validate the option
 * against an older enum reject it with a TypeError — so it is only sent where it is needed
 * (http:// to a loopback or private host), and a TypeError is retried once without it.
 * Source: developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
 */
import type { EndpointReach } from '@/contracts/model';
import { networkError } from './errors';
import type { ErrorContext, NetworkFailureFacts } from './errors';

export type AddressSpace = 'loopback' | 'local';

function ipv4Octets(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}

function classifyIpv4(o: number[]): EndpointReach {
  const [a = 0, b = 0] = o;
  if (a === 127 || a === 0) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 169 && b === 254) return 'private'; // link-local
  if (a === 100 && b >= 64 && b <= 127) return 'private'; // CGNAT range, used by Tailscale
  return 'public';
}

function classifyIpv6(host: string): EndpointReach {
  const h = host.toLowerCase();
  if (h === '::1' || h === '::') return 'loopback';
  // IPv4-mapped (::ffff:a.b.c.d or its hex form ::ffff:7f00:1)
  const mapped = /^::ffff:(.+)$/.exec(h);
  if (mapped?.[1]) {
    const dotted = ipv4Octets(mapped[1]);
    if (dotted) return classifyIpv4(dotted);
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped[1]);
    if (hex?.[1] && hex[2]) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return classifyIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
    }
  }
  if (/^f[cd]/.test(h)) return 'private'; // fc00::/7 unique local
  if (/^fe[89ab]/.test(h)) return 'private'; // fe80::/10 link-local
  return 'public';
}

const PRIVATE_SUFFIXES = ['.local', '.lan', '.internal', '.home.arpa', '.ts.net'];

/** Decide where an endpoint lives from its URL alone. Unparseable input is treated as public. */
export function classifyReach(url: string): EndpointReach {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'public';
  }
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host.startsWith('[') && host.endsWith(']')) return classifyIpv6(host.slice(1, -1));
  if (host.includes(':')) return classifyIpv6(host);
  const v4 = ipv4Octets(host);
  if (v4) return classifyIpv4(v4);
  if (host === 'localhost' || host.endsWith('.localhost')) return 'loopback';
  if (PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) return 'private';
  if (!host.includes('.')) return 'private'; // single-label name: a machine on the local network
  return 'public';
}

/**
 * The `targetAddressSpace` to declare, if any. Only http:// needs it (https:// requests are
 * classified by Chrome after DNS resolution, with no mixed-content problem to solve).
 */
export function addressSpaceFor(
  url: string,
  reach: EndpointReach = classifyReach(url),
): AddressSpace | undefined {
  if (!/^http:/i.test(url)) return undefined;
  if (reach === 'loopback') return 'loopback';
  if (reach === 'private') return 'local';
  return undefined;
}

/** True unless this browser rejects the option outright (older enum → TypeError at construction). */
export function acceptsTargetAddressSpace(): boolean {
  if (typeof Request !== 'function') return true;
  try {
    new Request('http://localhost/', { targetAddressSpace: 'loopback' } as RequestInit);
    return true;
  } catch {
    return false;
  }
}

type PermissionState3 = 'granted' | 'denied' | 'prompt';

/**
 * Read the granular LNA permission. The legacy combined name ('local-network-access') is never
 * queried: it crashes the renderer in older Chrome versions.
 */
export async function queryLocalNetworkPermission(
  reach: EndpointReach,
): Promise<PermissionState3 | undefined> {
  if (reach === 'public') return undefined;
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
  if (!permissions?.query) return undefined;
  const name = reach === 'loopback' ? 'loopback-network' : 'local-network';
  try {
    const status = await permissions.query({ name: name as PermissionName });
    return status.state as PermissionState3;
  } catch {
    return undefined; // unknown permission name in this browser
  }
}

export interface TransportEndpoint {
  preset?: string;
  reach: EndpointReach;
  selfHosted?: boolean;
}

export interface Transport {
  /** Perform the request. Resolves with the Response whatever its status; rejects with ModelError. */
  send(url: string, init: RequestInit, endpoint: TransportEndpoint): Promise<Response>;
  /**
   * True when the URL is on the app's own origin — the household server's pass-through to its
   * model. Such requests need no address-space declaration, key, CORS or browser permission.
   */
  isSameOrigin?(url: string): boolean;
}

export interface TransportOptions {
  fetch?: typeof fetch;
  /** Origin of the page (defaults to location.origin); decides the mixed-content hint. */
  origin?: string;
  /** Override feature detection (tests). */
  acceptsTargetAddressSpace?: () => boolean;
  /** Override the permission lookup (tests). */
  queryPermission?: (reach: EndpointReach) => Promise<PermissionState3 | undefined>;
  /** Override navigator.onLine (tests). */
  isOffline?: () => boolean;
}

function pageProtocolOf(origin: string | undefined): string | undefined {
  const source = origin ?? (typeof location !== 'undefined' ? location.origin : undefined);
  if (!source) return undefined;
  try {
    return new URL(source).protocol;
  } catch {
    return undefined;
  }
}

export function createTransport(options: TransportOptions = {}): Transport {
  // Always call fetch with the global as `this`: a bare reference to window.fetch throws
  // "Illegal invocation" when called unbound.
  const injected = options.fetch;
  const doFetch: typeof fetch = injected
    ? (input, init) => injected.call(globalThis, input, init)
    : (input, init) => globalThis.fetch(input, init);
  const accepts = options.acceptsTargetAddressSpace ?? acceptsTargetAddressSpace;
  const queryPermission = options.queryPermission ?? queryLocalNetworkPermission;
  const isOffline =
    options.isOffline ?? (() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const pageProtocol = pageProtocolOf(options.origin);
  const pageOrigin =
    options.origin ?? (typeof location !== 'undefined' ? location.origin : undefined);
  const isSameOrigin = (url: string): boolean => {
    if (!pageOrigin || pageOrigin === 'null') return false;
    try {
      return new URL(url).origin === new URL(pageOrigin).origin;
    } catch {
      return false;
    }
  };
  /** Origins where declaring the address space made the request fail and leaving it out worked. */
  const withoutSpace = new Set<string>();
  let accepted: boolean | undefined;

  async function explain(
    err: unknown,
    url: string,
    endpoint: TransportEndpoint,
    signal?: AbortSignal | null,
  ) {
    const ctx: ErrorContext = {
      preset: endpoint.preset,
      reach: endpoint.reach,
      selfHosted: endpoint.selfHosted,
      url,
      pageProtocol,
      sameOrigin: isSameOrigin(url),
    };
    const facts: NetworkFailureFacts = { offline: isOffline() };
    if (endpoint.reach !== 'public' && !ctx.sameOrigin && !signal?.aborted) {
      facts.permission = await queryPermission(endpoint.reach).catch(() => undefined);
    }
    return networkError(err, ctx, signal, facts);
  }

  return {
    isSameOrigin,
    async send(url, init, endpoint) {
      const signal = init.signal ?? undefined;
      let origin = url;
      try {
        origin = new URL(url).origin;
      } catch {
        /* keep the raw string as the cache key */
      }
      // The app's own server is never "another address space", whatever its address looks like.
      const space = isSameOrigin(url) ? undefined : addressSpaceFor(url, endpoint.reach);
      try {
        if (space && !withoutSpace.has(origin)) {
          accepted ??= accepts();
          if (accepted) {
            try {
              return await doFetch(url, { ...init, targetAddressSpace: space } as RequestInit);
            } catch (err) {
              if (signal?.aborted || !(err instanceof TypeError)) throw err;
              // Either this browser rejects the option, or the declared space was wrong. Try plain.
              const response = await doFetch(url, init);
              withoutSpace.add(origin);
              return response;
            }
          }
        }
        return await doFetch(url, init);
      } catch (err) {
        throw await explain(err, url, endpoint, signal);
      }
    },
  };
}

/**
 * Tidy an address the learner typed or pasted: add a scheme, drop a trailing slash or a pasted
 * endpoint path, and default to the /v1 root that OpenAI-compatible servers and Anthropic use.
 */
export function normalizeBaseUrl(input: string): string {
  let value = (input ?? '').trim();
  if (!value) return value;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const guess = classifyReach(`http://${value}`);
    const tailnet = /\.ts\.net(:\d+)?(\/|$)/i.test(value);
    value = `${guess === 'public' || tailnet ? 'https' : 'http'}://${value}`;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  let path = url.pathname.replace(/\/+$/, '');
  path = path.replace(/\/(chat\/completions|completions|messages|models|responses)$/i, '');
  if (path === '') path = '/v1';
  return `${url.origin}${path}`;
}

/** Join a base URL and a relative path, refusing anything that would leave the base's origin. */
export function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//') || path.includes('\\')) {
    throw new TypeError('Path must be relative to the connection’s base URL.');
  }
  const joined = `${base}/${path.replace(/^\/+/, '')}`;
  if (new URL(joined).origin !== new URL(base).origin) {
    throw new TypeError('Path must stay on the connection’s host.');
  }
  return joined;
}
