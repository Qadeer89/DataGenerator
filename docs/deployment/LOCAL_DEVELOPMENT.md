# Local development (Windows PowerShell)

Needs: Git, Node 24 or newer, Python 3.14 (tests only), Google Chrome.

```powershell
git clone https://github.com/Qadeer89/DataGenerator.git
```
```powershell
cd DataGenerator\app
```
```powershell
npm ci
```
Downloads the pinned Python wheels once from the Pyodide CDN (checked by sha256) into `public\runtime`:
```powershell
npm run vendor
```
```powershell
python -m venv ..\phase0\.venv
```
```powershell
..\phase0\.venv\Scripts\Activate.ps1
```
```powershell
pip install -r requirements-test.txt
```
```powershell
npx playwright install firefox
```

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Unit tests | `npm test` |
| Python tests (venv active) | `npm run test:py` |
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| Security checks | `npm run audit` (security tests run inside the unit, Python and E2E suites) |
| E2E, Chrome and Firefox (builds first) | `npm run test:e2e` |
| Large run limits | `npm run test:e2e:limit` |
| Production build | `npm run build` |
| Inspect the build | `npm run verify:dist` then `npm run serve` (http://127.0.0.1:4321) |
| Commit and push | `git add -A`, `git commit -m "..."`, `git push origin main` |

Platform notes: the E2E helpers find Python at `phase0\.venv\Scripts\python.exe`; set `TDG_PYTHON` on other systems. `npm run serve` applies the production headers, `npm run dev` does not. Build-time values are listed in `app/.env.example`; set them in the shell, they are public.
