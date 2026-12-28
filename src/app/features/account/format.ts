/** Small formatting helpers shared by the account, connect and progress screens. */
import { ModelError } from '@/contracts/model';
import { AuthError } from '@/data';

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function timeAgo(then: number, now: number = Date.now()): string {
  const seconds = Math.round((then - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 3600) return RELATIVE.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 14 * 86_400) return RELATIVE.format(Math.round(seconds / 86_400), 'day');
  if (abs < 70 * 86_400) return RELATIVE.format(Math.round(seconds / (7 * 86_400)), 'week');
  if (abs < 365 * 86_400) return RELATIVE.format(Math.round(seconds / (30.4 * 86_400)), 'month');
  return RELATIVE.format(Math.round(seconds / (365 * 86_400)), 'year');
}

/** A span of time in plain words: "2 days", "3 weeks", "4 months". */
export function spanInWords(ms: number): string {
  const days = Math.max(1, Math.round(ms / 86_400_000));
  if (days < 14) return days === 1 ? 'a day' : `${days} days`;
  if (days < 70) return `${Math.round(days / 7)} weeks`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const years = Math.round(days / 365);
  return years === 1 ? 'a year' : `${years} years`;
}

export const plural = (count: number, one: string, many: string = `${one}s`): string => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/**
 * What to tell the learner when an account request fails. `AuthError` messages are written to
 * be shown as they are; anything else gets a calm general line.
 */
export function authMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.code === 'rate_limited' && error.retryAfter) {
      // A lockout after wrong passwords lasts minutes: say it in minutes, as the server does.
      const seconds = Math.ceil(error.retryAfter);
      return seconds >= 90 ? `Too many attempts. Try again in about ${plural(Math.ceil(seconds / 60), 'minute')}.` : `Too many attempts. Try again in ${plural(seconds, 'second')}.`;
    }
    return error.message;
  }
  return 'That did not work. Nothing was changed — try again in a moment.';
}

export const authCode = (error: unknown): AuthError['code'] | null => (error instanceof AuthError ? error.code : null);

/** A model failure as a title and a next step. The hint is the part worth reading. */
export function modelFailure(error: unknown): { code: ModelError['code']; message: string; hint: string } {
  if (error instanceof ModelError) return { code: error.code, message: error.message, hint: error.hint ?? 'Try again in a moment.' };
  return { code: 'unknown', message: error instanceof Error ? error.message : 'Something went wrong.', hint: 'Try again in a moment.' };
}
