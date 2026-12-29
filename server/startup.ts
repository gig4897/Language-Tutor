/** Start-up decisions of the self-hosted server that are worth testing on their own. */
import type { Config } from './env';
import { ConfigError } from './env';

/**
 * Where to listen. Only this computer by default: Tailscale Serve or a reverse proxy on the
 * same machine publishes it. The container image sets HOST=0.0.0.0, because inside a container
 * "this computer" is the container itself and Docker decides what is published.
 */
export function listenAddress(env: Record<string, string | undefined>): {
  port: number;
  hostname: string;
} {
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new ConfigError('PORT must be a port number');
  return { port, hostname: env.HOST?.trim() || '127.0.0.1' };
}

const isLocalName = (host: string) =>
  host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/** What the person running the server should know, said once at start. */
export function startupNotes(config: Config, hostname: string): string[] {
  const notes: string[] = [];
  notes.push(`accepting sign-ins from: ${config.origins.join(', ')}`);
  notes.push(
    config.signup === 'open'
      ? 'sign-up: OPEN to anyone who can reach this server (ALLOW_SIGNUP=true). Set it back to false once the accounts exist.'
      : config.signup === 'closed'
        ? 'sign-up: closed (ALLOW_SIGNUP=false)'
        : 'sign-up: the first account only. To add someone later: set ALLOW_SIGNUP=true, create the account, set it back.',
  );
  notes.push(
    `model server: ${config.model ? 'connected' : 'none (set MODEL_UPSTREAM)'}${config.speech ? ' · speech server: connected' : ''}`,
  );
  for (const origin of config.origins) {
    if (origin.startsWith('http://') && !isLocalName(new URL(origin).hostname)) {
      notes.push(
        `warning: ${origin} is plain http. Passwords and sign-in sessions cross that network unencrypted, so anyone on it can read them and act as that person. Phones will also refuse to install the app or use the camera and microphone there. Prefer an https address (Tailscale Serve).`,
      );
    }
  }
  if (!isLocalName(hostname) && hostname !== '::1') {
    notes.push(
      `listening on ${hostname}: reachable from other machines on the network. Make sure a firewall, Docker's port mapping or Tailscale decides who that is.`,
    );
  }
  return notes;
}
