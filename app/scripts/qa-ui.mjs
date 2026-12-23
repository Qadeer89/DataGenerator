import { chromium } from '@playwright/test';
import { startServer } from './serve.mjs';
const server = await startServer();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const width of [360, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
  await page.setViewportSize({ width, height: 900 });
  const row = [];
  for (const url of ['/', '/generator/']) {
    await page.goto(server.origin + url);
    if (url !== '/') await page.getByTestId('preview').waitFor({ timeout: 150000 });
    const r = await page.evaluate(() => {
      const vis = (e) => e.getClientRects().length && !e.closest('[hidden]') && !e.classList.contains('sr-only');
      const controls = [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=file]), textarea, summary, a.btn')].filter(vis);
      const small = controls.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => `${e.tagName}:${(e.textContent || e.id).trim().slice(0, 14)}:${Math.round(e.getBoundingClientRect().height)}`);
      const unnamed = controls.filter((e) => !(e.getAttribute('aria-label') || e.labels?.length || (e.tagName !== 'SELECT' && e.textContent.trim()))).map((e) => e.outerHTML.slice(0, 80));
      const tiny = [...document.querySelectorAll('body *')].filter((e) => vis(e) && e.children.length === 0 && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 11.5).length;
      return { over: document.documentElement.scrollWidth - innerWidth, controls: controls.length, small: [...new Set(small)].slice(0, 6), unnamed, tiny };
    });
    row.push(`${url} overflow=${r.over} controls=${r.controls} under44=${r.small.length ? r.small.join('|') : 0} unnamed=${r.unnamed.length}${r.unnamed[0] ?? ''} tinyText=${r.tiny}`);
  }
  console.log(width, '::', row.join(' || '));
}
await page.goto(server.origin + '/');
const contrast = await page.evaluate(() => {
  const lum = (h) => { const [r, g, b] = h.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return ((x + 0.05) / (y + 0.05)).toFixed(2); };
  return { bodyOnWhite: ratio('3d4a66', 'ffffff'), mutedOnWhite: ratio('5b6780', 'ffffff'), mutedOnSurface: ratio('5b6780', 'f7f9fd'), linkOnWhite: ratio('0e4bce', 'ffffff'), whiteOnPrimary: ratio('ffffff', '155eef') };
});
console.log(JSON.stringify(contrast));
await browser.close();
await server.close();
