import type { APIRoute } from 'astro';
import { SITE } from '../site.config';

export const GET: APIRoute = () => new Response(`google.com, ${SITE.adsensePublisher}, DIRECT, f08c47fec0942fa0\n`);
