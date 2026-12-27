/**
 * SEAM for outgoing mail. Nothing is sent today: no mail provider is configured, so accounts are
 * not email-verified and there is no password reset.
 *
 * To turn both on, pass a `Mailer` to `createApp(env, { mailer })` (one function that hands a
 * message to your provider). That wires Better Auth's verification and reset mails through it and
 * exposes the matching /api/auth routes; then set `requireEmailVerification` in ./auth.ts.
 */
import type { BetterAuthOptions } from 'better-auth';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export type Mailer = (message: MailMessage) => Promise<void>;

type EmailAndPassword = NonNullable<BetterAuthOptions['emailAndPassword']>;
type EmailVerification = NonNullable<BetterAuthOptions['emailVerification']>;

export function mailOptions(mailer: Mailer): {
  emailAndPassword: Pick<EmailAndPassword, 'sendResetPassword'>;
  emailVerification: EmailVerification;
} {
  return {
    emailAndPassword: {
      sendResetPassword: async ({ user, url }) => {
        await mailer({
          to: user.email,
          subject: 'Reset your password',
          text: `Use this link to choose a new password. It works for one hour.\n\n${url}\n\nIf you did not ask for this, you can ignore this message.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await mailer({
          to: user.email,
          subject: 'Confirm your email address',
          text: `Confirm this address to finish setting up your account.\n\n${url}`,
        });
      },
    },
  };
}
