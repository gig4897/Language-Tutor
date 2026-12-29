/**
 * The public site's one moving part: passes a learner's requests on to Cloudflare Workers AI with
 * the learner's own token, because Cloudflare refuses requests from web pages. It holds no token,
 * keeps nothing and logs nothing. See server/cloudflare.ts.
 *
 * An edge function rather than a serverless one: it only waits and hands bytes on, and here
 * waiting is free and answers can stream for as long as they need.
 */
// Deno needs the file name in full.
import { CLOUDFLARE_MOUNT, relayToCloudflare } from '../../server/cloudflare.ts';

export default (request: Request): Promise<Response> =>
  relayToCloudflare(request, new URL(request.url).pathname.slice(CLOUDFLARE_MOUNT.length));

export const config = {
  path: '/api/cloudflare/*',
  // Far above what one household's lessons need; stops one address from leaning on the site.
  rateLimit: {
    action: 'rate_limit',
    aggregateBy: ['ip', 'domain'],
    windowSize: 60,
    windowLimit: 180,
  },
};
