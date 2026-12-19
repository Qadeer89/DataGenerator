import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { FILES } from '../../scripts/gen-nginx.mjs';
import { SECURITY_HEADERS } from '../../scripts/security-headers.mjs';

const NGINX = path.resolve(import.meta.dirname, '..', '..', '..', 'deploy', 'nginx');

describe('nginx configuration', () => {
  it('committed files match the generator (run npm run nginx:config after changing headers)', () => {
    for (const [name, make] of Object.entries(FILES)) expect(fs.readFileSync(path.join(NGINX, name), 'utf8')).toBe((make as () => string)());
  });

  it('sends every security header, the WebAssembly type, and nothing looser than the tests use', () => {
    const conf = fs.readFileSync(path.join(NGINX, 'data.tetratrack.top.conf'), 'utf8');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(conf).toContain(`add_header ${k} "${v}" always;`);
    expect(conf).toContain('application/wasm');
    expect(conf).not.toMatch(/unsafe-inline|'unsafe-eval'|proxy_pass|includeSubDomains|default_server/);
    for (const block of conf.match(/^ *location[^{]*\{[^}]*\}/gm) ?? []) expect(block).not.toContain('add_header');
  });
});
