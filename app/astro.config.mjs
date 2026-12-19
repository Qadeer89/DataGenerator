import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// Without a publisher id the ad loader is replaced by an empty module, so a production build ships no ad code.
const noAds = {
  name: 'tdg-no-ads',
  enforce: 'pre',
  resolveId: (id) => (!process.env.ADSENSE_CLIENT && id.endsWith('/lib/ads') ? '\0tdg-no-ads' : null),
  load: (id) => (id === '\0tdg-no-ads' ? 'export {};' : null),
};

export default defineConfig({
  // Production domain. SITE_URL overrides it (canonical URLs and the sitemap use it).
  site: process.env.SITE_URL || 'https://data.tetratrack.top',
  trailingSlash: 'always',
  output: 'static',
  integrations: [react()],
  markdown: { syntaxHighlight: false }, // highlighter output uses inline styles, which the CSP forbids
  vite: { plugins: [noAds, tailwindcss()], worker: { format: 'es' }, build: { assetsInlineLimit: 0 } },
  build: { inlineStylesheets: 'never' },
});
