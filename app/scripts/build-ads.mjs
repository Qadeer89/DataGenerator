// Test-only build with advertising switched on and a dummy publisher id, into dist-ads/. Never deploy it.
import { execSync } from 'node:child_process';

execSync('npx astro build --outDir dist-ads', {
  stdio: 'inherit',
  env: { ...process.env, ADSENSE_CLIENT: 'ca-pub-0000000000000000', ADSENSE_SLOT: '0000000000', CONSENT_MODE: 'local' },
});
