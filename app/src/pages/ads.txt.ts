import type { APIRoute } from 'astro';
import { SITE } from '../site.config';

export const GET: APIRoute = () => new Response(SITE.adsenseClient ? `google.com, ${SITE.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n` : '# No advertising sellers are authorised yet.\n');
