// Builds a clean production site and packs it as release/<name>.tar.gz plus a .sha256 file.
// Refuses uncommitted changes, so every release maps to one commit (--allow-dirty for local rehearsal only).
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listFiles, verifyDist } from './verify-dist.mjs';

const APP = path.resolve(import.meta.dirname, '..');
const git = (...a) => execFileSync('git', a, { cwd: APP, encoding: 'utf8' }).trim();
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const dirty = git('status', '--porcelain') !== '';
if (dirty && !process.argv.includes('--allow-dirty')) {
  process.stderr.write('Uncommitted changes. Commit first, or use --allow-dirty for a rehearsal that must not be deployed.\n');
  process.exit(1);
}
const env = { ...process.env };
for (const k of ['ADSENSE_CLIENT', 'ADSENSE_SLOT', 'CONSENT_MODE', 'SITE_URL']) delete env[k];
// A stray SITE_URL is still ignored. The release origin changes only through the explicit RELEASE_SITE_URL,
// and the same value feeds build and verify. Production is the root domain (moved from data.tetratrack.top on 2026-12-22).
const origin = process.env.RELEASE_SITE_URL || 'https://tetratrack.top';
env.SITE_URL = origin;
execSync('npx astro build', { cwd: APP, stdio: 'inherit', env });

const dist = path.join(APP, 'dist');
const problems = verifyDist(dist, origin);
if (problems.length) {
  process.stderr.write(problems.join('\n') + '\n');
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const commit = git('rev-parse', 'HEAD');
fs.writeFileSync(path.join(dist, 'release.json'), JSON.stringify({ version, commit, dirty, builtAt: new Date().toISOString() }, null, 2) + '\n');
const sums = listFiles(dist).filter((f) => f !== 'SHA256SUMS').sort().map((f) => `${sha(path.join(dist, f))}  ${f}`);
fs.writeFileSync(path.join(dist, 'SHA256SUMS'), sums.join('\n') + '\n');

const out = path.join(APP, 'release');
fs.mkdirSync(out, { recursive: true });
const name = `tetratrack-data-generator-${version}-${commit.slice(0, 8)}${dirty ? '-dirty' : ''}.tar.gz`;
execFileSync('tar', ['-czf', `release/${name}`, '-C', 'dist', '.'], { cwd: APP });
fs.writeFileSync(path.join(out, `${name}.sha256`), `${sha(path.join(out, name))}  ${name}\n`);
process.stdout.write(`release/${name} (${(fs.statSync(path.join(out, name)).size / 1e6).toFixed(1)} MB)\n`);
