/**
 * Node's built-in `fetch` ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set when the process
 * starts. Call this first in every command: when a proxy is configured and the flag is missing,
 * it runs the same command again with the flag set and exits with that run's status.
 */
import { spawnSync } from 'node:child_process';

export function ensureProxyEnv(): void {
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (!proxy || process.env.NODE_USE_ENV_PROXY) return;
  const res = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_USE_ENV_PROXY: '1',
      // The proxy support is flagged experimental; its warning would otherwise open every run.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --disable-warning=UNDICI-EHPA`.trim(),
    },
  });
  process.exit(res.status ?? 1);
}
