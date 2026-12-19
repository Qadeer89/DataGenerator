import type { APIRoute } from 'astro';
import { GUIDES } from '../lib/guides';

const PAGES = ['/', '/generator/', '/guides/', '/formats/', '/privacy/', '/privacy-policy/', '/terms/', '/about/', '/contact/'];

export const GET: APIRoute = ({ site }) => {
  const urls = [...PAGES, ...GUIDES.map((g) => g.url)].map((p) => `  <url><loc>${new URL(p, site).href}</loc></url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, { headers: { 'Content-Type': 'application/xml' } });
};
