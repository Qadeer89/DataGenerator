# Release process

Branches: `main` is releasable. Work on `feature/*` or `fix/*`; use `release/x.y` only if a release needs stabilising. No force push, no amending pushed commits.

1. Set the version in `app/package.json` and add an entry to `docs/RELEASE_NOTES.md`.
2. Run every item in `docs/RELEASE_CHECKLIST.md`. A failed critical item blocks the release.
3. Commit and push. The working tree must be clean.
4. In `app/`:
```powershell
$env:CONTACT_EMAIL = '<public address>'; $env:LOG_RETENTION = '<for example 14 days>'; npm run release
```
This builds, verifies and writes `app/release/tetratrack-data-generator-<version>-<commit>.tar.gz` and its `.sha256`. `release.json` inside records version and commit, served at `/release.json`.
5. Deploy by hand with VPS_DEPLOYMENT.md, then tag the commit:
```powershell
git tag -a v0.5.0 -m "v0.5.0"
```
```powershell
git push origin v0.5.0
```
