# Release checklist

Critical (any failure blocks the release):
- [ ] `npm test` (includes nginx config drift and header checks)
- [ ] `npm run test:py`
- [ ] `npm run typecheck` and `npm run lint`
- [ ] `npm run test:e2e` and `npm run test:e2e:limit` (privacy canary, no external requests, worker load, CSP, MIME, links, content)
- [ ] `bash deploy/test-deploy.sh`
- [ ] `npm run release` on a clean tree (build, asset checksums, no source maps, no localhost, no ad code)
- [ ] `npm run audit`: no high or critical findings

Owner:
- [ ] Contact email and log retention set at build time; no "Draft" notice left on /privacy-policy/
- [ ] Legal pages reviewed
- [ ] `nginx -t` passes on the VPS
- [ ] Production smoke tests (VPS_DEPLOYMENT.md, section J) pass
- [ ] Manual check on a real phone and Safari, or the gap accepted in writing
