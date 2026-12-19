/**
 * Advertising loader for guide pages only. The generator page never imports this.
 * Nothing is requested from Google until consent allows it.
 */
import { cleanupOrphans } from './storage';

const KEY = 'tdg-ad-consent';
const cfg = document.getElementById('ad-config');

const read = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* storage blocked: ask again next time */ } };

async function load(client: string, slot: string) {
  // Ad scripts run on our origin, so they could read browser storage. Remove leftover export files first,
  // and show no ads while another tab still holds one.
  try {
    if ((await cleanupOrphans()).kept.length > 0) return;
  } catch {
    return;
  }
  for (const box of document.querySelectorAll<HTMLElement>('[data-ad-box]')) {
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.display = 'block';
    ins.dataset.adClient = client;
    if (slot) ins.dataset.adSlot = slot;
    ins.dataset.adFormat = 'auto';
    box.querySelector('[data-ad-target]')?.appendChild(ins);
    box.hidden = false;
    const w = window as unknown as { adsbygoogle?: object[] };
    (w.adsbygoogle ??= []).push({});
  }
  const s = document.createElement('script');
  s.async = true;
  s.crossOrigin = 'anonymous';
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  document.head.appendChild(s);
}

if (cfg) {
  const { client = '', slot = '', consent = 'local' } = cfg.dataset;
  const banner = document.getElementById('consent');
  if (consent === 'google') {
    void load(client, slot);
  } else {
    const stored = read();
    // A Global Privacy Control signal counts as "reject" until the visitor says otherwise.
    const gpc = (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
    if (stored === 'granted') void load(client, slot);
    else if (stored === null && !gpc && banner) banner.hidden = false;
    document.getElementById('consent-accept')?.addEventListener('click', () => {
      write('granted');
      if (banner) banner.hidden = true;
      void load(client, slot);
    });
    document.getElementById('consent-reject')?.addEventListener('click', () => {
      const had = read() === 'granted';
      write('denied');
      if (banner) banner.hidden = true;
      if (had) location.reload(); // drop already loaded ad code
    });
    for (const b of document.querySelectorAll('[data-ad-choices]')) {
      b.removeAttribute('hidden');
      b.addEventListener('click', () => { if (banner) banner.hidden = false; });
    }
  }
}
