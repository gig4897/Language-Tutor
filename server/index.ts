/** Public surface of the API server. Entrypoints: dev.ts, selfhost.ts, netlify/functions/api.ts. */
export { createApp } from './app';
export type { App, AppDeps } from './app';
export { envFromProcess, readConfig, ConfigError } from './env';
export type { AppEnv, Config } from './env';
export { migrate } from './migrator';
export type { MigrateResult } from './migrator';
export type { Mailer, MailMessage } from './email';
export { createPool, poolConfigFromUrl } from './db';
