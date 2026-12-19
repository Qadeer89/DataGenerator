import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Production domain. SITE_URL overrides it (canonical URLs and the sitemap use it).
  site: process.env.SITE_URL || 'https://data.tetratrack.top',
  trailingSlash: 'always',
  output: 'static',
  integrations: [react()],
  markdown: { syntaxHighlight: false }, // highlighter output uses inline styles, which the CSP forbids
  vite: { plugins: [tailwindcss()], worker: { format: 'es' }, build: { assetsInlineLimit: 0 } },
  build: { inlineStylesheets: 'never' },
});
