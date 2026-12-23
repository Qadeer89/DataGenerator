// Visual QA helper: node scripts/screenshots.mjs <outDir> [widths...]  (needs a built dist/)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { startServer } from './serve.mjs';

const out = path.resolve(process.argv[2] ?? 'screenshots');
const widths = process.argv.slice(3).map(Number);
const sizes = widths.length ? widths : [1440, 390];
fs.mkdirSync(out, { recursive: true });
const server = await startServer();
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of sizes) {
    const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 900 } });
    for (const [name, url] of [['home', '/'], ['generator', '/generator/'], ['guide', '/guides/getting-started/'], ['formats', '/formats/']]) {
      await page.goto(server.origin + url);
      if (name === 'generator') {
        await page.getByTestId('preview').waitFor({ timeout: 150_000 });
      }
      await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      process.stdout.write(`${width} ${name} overflow=${over}\n`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
