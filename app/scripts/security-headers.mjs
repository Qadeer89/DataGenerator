// Single source of truth for response headers. The local test server uses it today; the production
// web server config (Phase 6) must be generated from this file so tests and production never drift.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'X-Frame-Options': 'DENY',
};

// Only guide articles may carry ads. Google does not support a host allow list for AdSense, so these pages need a
// looser policy. Everything else, the generator, the worker and the runtime included, keeps the strict one.
export const AD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "frame-src https:",
  "connect-src 'self' https:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const isAdPath = (pathname) => /^\/guides\/[a-z0-9-]+\/(index\.html)?$/.test(pathname);

export function headersFor(pathname, { ads = false } = {}) {
  if (!ads || !isAdPath(pathname)) return SECURITY_HEADERS;
  return { ...SECURITY_HEADERS, 'Content-Security-Policy': AD_CSP, 'Referrer-Policy': 'strict-origin-when-cross-origin' };
}
