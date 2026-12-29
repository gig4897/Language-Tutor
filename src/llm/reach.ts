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
import { ModelError } from '@/contracts/model';
import type { EndpointReach } from '@/contracts/model';
import { NETWORK_HINTS, networkError } from './errors';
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

/**
 * Requests this device keeps running at once on a model the learner serves themselves (their own
 * model server, or the household server's pass-through). Such a machine answers them one after
 * another anyway, and the pass-through refuses a fifth from one account (`UPSTREAM_MAX_CONCURRENT`,
 * default 4) — while one debrief alone asks five things at once. Further requests wait their
 * turn here instead of being refused there. Cloud providers are not held back.
 */
export const OWN_SERVER_MAX_CONCURRENT = 3;
/** A response nobody is reading any more gives its turn back after this long. */
const HELD_IDLE_MS = 150_000;

export interface TransportOptions {
  fetch?: typeof fetch;
  /** How many requests to a self-served model may run at once (default `OWN_SERVER_MAX_CONCURRENT`). */
  ownServerConcurrency?: number;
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

/** Whether a request carries a key: any header whose name says so, not only the ones we set. */
function carriesSecret(headers: HeadersInit | undefined): boolean {
  let found = false;
  new Headers(headers).forEach((_value, name) => {
    if (/auth|cookie|(^|-)(api-?)?key$|token|secret/i.test(name)) found = true;
  });
  return found;
}

/**
 * How a request may treat redirects. Browsers strip Authorization on a cross-origin redirect but
 * not x-api-key, and neither the body, so nothing is ever passed on to another host:
 *   • with a key: the browser fails the request at any redirect;
 *   • without one, to the app's own server: followed, but only within that origin;
 *   • without one, anywhere else: not followed. Browsers do not reveal where a redirect points
 *     until it has been followed, so "only if it stays on the same host" cannot be checked first.
 */
function redirectPolicy(secret: boolean, sameOrigin: boolean): RequestInit {
  if (secret) return { redirect: 'error' };
  if (sameOrigin) return { redirect: 'follow', mode: 'same-origin' };
  return { redirect: 'manual' };
}

function isRedirect(response: Response): boolean {
  return response.type === 'opaqueredirect' || [301, 302, 303, 307, 308].includes(response.status);
}

/** A first-come, first-served limit on how many things run at once. */
class Gate {
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  /** Resolves with a `release` to call exactly once when done. Rejects if the signal aborts first. */
  acquire(signal?: AbortSignal | null): Promise<() => void> {
    const take = (): (() => void) => {
      this.running += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.running -= 1;
        this.waiting.shift()?.();
      };
    };
    if (this.running < this.limit) return Promise.resolve(take());
    return new Promise((resolve, reject) => {
      const abortError = () =>
        signal?.reason ?? new DOMException('The request was cancelled.', 'AbortError');
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      const go = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(take());
      };
      const onAbort = () => {
        const at = this.waiting.indexOf(go);
        if (at >= 0) this.waiting.splice(at, 1);
        reject(abortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.push(go);
    });
  }
}

/**
 * The same response, whose turn is given back when its body has been read to the end, is
 * cancelled, fails — or has not been touched for a long while. (A streamed reply occupies the
 * model until its last byte, so the turn is held for as long as the body is.)
 */
function heldUntilRead(response: Response, release: () => void): Response {
  if (!response.body || [101, 204, 205, 304].includes(response.status)) {
    release();
    return response;
  }
  const reader = response.body.getReader();
  let idle: ReturnType<typeof setTimeout> | undefined;
  const done = () => {
    if (idle) clearTimeout(idle);
    release();
  };
  const touch = () => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(release, HELD_IDLE_MS);
  };
  touch();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      touch();
      try {
        const { done: ended, value } = await reader.read();
        if (ended) {
          done();
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (err) {
        done();
        controller.error(err);
      }
    },
    cancel(reason) {
      done();
      return reader.cancel(reason);
    },
  });
  const copy = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  // `url` is read-only on a constructed Response: keep the original's where something asks for it.
  Object.defineProperty(copy, 'url', { value: response.url, configurable: true });
  return copy;
}

const redirectError = () =>
  new ModelError('network', 'The address answered with a redirect.', NETWORK_HINTS.redirect);

/** How long to spend finding out whether a failure was a redirect. */
const REDIRECT_CHECK_MS = 5000;

/**
 * Providers that refuse requests from web pages, and where on the app's own origin such a request
 * is passed on instead (server/cloudflare.ts holds the same path). A connection keeps the
 * provider's real address: only the sending changes, so errors, labels and the key's owner are
 * the provider's throughout.
 */
const RELAYED: ReadonlyArray<{ from: string; to: string }> = [
  { from: 'https://api.cloudflare.com/client/v4/accounts/', to: '/api/cloudflare/' },
];

/** The address to send to: the same one, unless this page needs a request passed on. */
export function relayedUrl(url: string, pageOrigin: string | undefined): string {
  // Outside a web page (scripts, tests without an origin) nothing stops a direct request.
  if (!pageOrigin || pageOrigin === 'null') return url;
  for (const { from, to } of RELAYED) {
    if (url.startsWith(from)) return new URL(to + url.slice(from.length), pageOrigin).href;
  }
  return url;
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
  /** One gate per self-served model server (by origin). */
  const gates = new Map<string, Gate>();
  const ownLimit = Math.max(
    1,
    Math.floor(options.ownServerConcurrency ?? OWN_SERVER_MAX_CONCURRENT),
  );
  const gateFor = (origin: string): Gate => {
    let gate = gates.get(origin);
    if (!gate) {
      gate = new Gate(ownLimit);
      gates.set(origin, gate);
    }
    return gate;
  };
  const relayed = (url: string) => relayedUrl(url, pageOrigin);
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

  /**
   * A refused redirect looks like any other network failure. Ask the same address again with no
   * key, headers or body, and see whether it redirects.
   */
  async function redirects(
    url: string,
    space: AddressSpace | undefined,
    signal: AbortSignal | undefined,
  ): Promise<boolean> {
    try {
      const limit = AbortSignal.timeout(REDIRECT_CHECK_MS);
      const init: RequestInit = {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      };
      return isRedirect(
        await doFetch(
          relayed(url),
          space ? ({ ...init, targetAddressSpace: space } as RequestInit) : init,
        ),
      );
    } catch {
      return false;
    }
  }

  async function perform(
    url: string,
    init: RequestInit,
    space: AddressSpace | undefined,
    origin: string,
    signal: AbortSignal | undefined,
  ): Promise<Response> {
    if (space) {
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
    return doFetch(url, init);
  }

  return {
    isSameOrigin,
    async send(url, given, endpoint) {
      const signal = given.signal ?? undefined;
      const sameOrigin = isSameOrigin(url);
      const secret = carriesSecret(given.headers);
      const init: RequestInit = { ...given, ...redirectPolicy(secret, sameOrigin) };
      let origin = url;
      try {
        origin = new URL(url).origin;
      } catch {
        /* keep the raw string as the cache key */
      }
      // The app's own server is never "another address space", whatever its address looks like.
      let space = sameOrigin ? undefined : addressSpaceFor(url, endpoint.reach);
      if (space && (withoutSpace.has(origin) || !(accepted ??= accepts()))) space = undefined;
      // A model the learner serves themselves gets a few requests at a time; the rest wait here.
      const own = sameOrigin || endpoint.selfHosted === true || endpoint.reach !== 'public';
      let release: (() => void) | undefined;
      if (own) {
        try {
          release = await gateFor(origin).acquire(signal);
        } catch (err) {
          throw await explain(err, url, endpoint, signal);
        }
      }
      let response: Response;
      try {
        response = await perform(relayed(url), init, space, origin, signal);
      } catch (err) {
        release?.();
        if (secret && err instanceof TypeError && !signal?.aborted && !isOffline()) {
          if (await redirects(url, space, signal)) throw redirectError();
        }
        throw await explain(err, url, endpoint, signal);
      }
      if (isRedirect(response)) {
        release?.();
        throw redirectError();
      }
      return release ? heldUntilRead(response, release) : response;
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
