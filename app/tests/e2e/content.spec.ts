import { test, expect, type APIRequestContext } from '@playwright/test';

const ORIGIN = 'https://tetratrack.top';
const paths = async (request: APIRequestContext) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => (m[1] as string).replace(ORIGIN, ''));
};
const meta = (html: string, re: RegExp) => re.exec(html)?.[1] ?? '';

test('sitemap, robots, ads.txt and 404', async ({ request }) => {
  const p = await paths(request);
  expect(p.length).toBe(26);
  expect(new Set(p).size).toBe(p.length);
  expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  expect(await (await request.get('/ads.txt')).text()).toBe('google.com, pub-8648402701007872, DIRECT, f08c47fec0942fa0\n');
  const missing = await request.get('/nope/');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('noindex');
});

test('every page has unique metadata, its own canonical URL, valid structured data and working links, without JavaScript', async ({ request }) => {
  const all = await paths(request);
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const links = new Set<string>();
  for (const path of all) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    const html = await res.text();
    const title = meta(html, /<title>([^<]+)<\/title>/);
    const description = meta(html, /<meta name="description" content="([^"]+)"/);
    expect(title.length, path).toBeGreaterThan(10);
    expect(description.length, path).toBeGreaterThan(40);
    expect(description.length, path).toBeLessThan(200);
    titles.add(title);
    descriptions.add(description);
    expect(meta(html, /<link rel="canonical" href="([^"]+)"/), path).toBe(ORIGIN + path);
    expect((html.match(/<h1[\s>]/g) ?? []).length, path).toBe(1);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(() => JSON.parse(m[1] as string), path).not.toThrow();
    for (const m of html.matchAll(/href="(\/[^"#?]*)"/g)) links.add(m[1] as string);
    expect(html, path).not.toMatch(/unlimited|10[- ]million|10,000,000|googlesyndication|adsbygoogle/i);
    if (path.startsWith('/guides/') && path !== '/guides/') {
      const words = meta(html, /<article[^>]*>([\s\S]*?)<\/article>/).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
      expect(words, `${path} word count`).toBeGreaterThan(250);
      expect(html, path).toContain('BreadcrumbList');
    }
  }
  expect(titles.size).toBe(all.length);
  expect(descriptions.size).toBe(all.length);
  for (const l of links) expect((await request.get(l)).status(), `link ${l}`).toBe(200);
});

for (const [name, viewport] of [['desktop', { width: 1366, height: 768 }], ['mobile', { width: 375, height: 812 }]] as const) {
  test(`${name}: every page fits the screen, is readable and content pages load no runtime and only the home page has a first party script`, async ({ page, request }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    const loaded: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => loaded.push(new URL(r.url()).pathname));
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    for (const path of await paths(request)) {
      if (path === '/generator/') continue;
      loaded.length = 0;
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} overflows`).toBeLessThanOrEqual(0);
      // The home page has one first party script (the static sample panel). No page may load the engine.
      expect(loaded.filter((u) => /\.(wasm|whl|py)$/.test(u) || u.startsWith('/runtime/')), path).toEqual([]);
      const scripts = loaded.filter((u) => /\.m?js$/.test(u));
      if (path === '/') expect(scripts.filter((u) => !u.startsWith('/_astro/')), path).toEqual([]);
      else expect(scripts, path).toEqual([]);
    }
    await page.goto('/generator/');
    await expect(page.getByTestId('engine-status')).toContainText('Engine ready', { timeout: 150_000 });
    await expect(page.getByTestId('preview')).toBeVisible({ timeout: 60_000 });
    const wide = await page.evaluate(() => {
      const over = document.documentElement.scrollWidth - window.innerWidth;
      const els = over > 0 ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 10)
        .map((e) => `${e.tagName} w=${Math.round(e.getBoundingClientRect().width)} ${e.getAttribute('class')?.slice(0, 80)}`) : [];
      return { over, els };
    });
    expect(wide.over, `generator overflows: ${wide.els.join(' | ')}`).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('lab Core Web Vitals on local content pages', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'layout-shift and LCP entries are Chromium only');
  for (const path of ['/', '/guides/', '/guides/pattern-fields/', '/formats/']) {
    await page.goto(path);
    const v = await page.evaluate(() => new Promise<{ lcp: number; cls: number }>((resolve) => {
      let lcp = 0;
      let cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { value: number }[]) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
      setTimeout(() => resolve({ lcp, cls }), 600);
    }));
    const bytes = await page.evaluate(() => performance.getEntries().reduce((a, e) => a + ((e as PerformanceResourceTiming).encodedBodySize ?? 0), 0));
    process.stdout.write(`VITALS ${path} lcp=${Math.round(v.lcp)}ms cls=${v.cls.toFixed(3)} bytes=${bytes}\n`);
    expect(v.lcp).toBeLessThan(2500);
    expect(v.cls).toBeLessThan(0.1);
  }
});
