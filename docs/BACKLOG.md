# Open items

## High priority
- **Chrome download status.** In automated Chrome the 11th automatic download from one page was held back while the app still showed "Done". The app cannot observe the browser's decision for anchor downloads. Options: word the status as "sent to your browser", and add a "download again" button.

## Outstanding verification
- Real worker hang: the stall watchdog is tested with a simulated stall, not with a truly hung Pyodide worker.
- Safari, iOS, Android and low-memory devices: not tested.
- SQL dialects other than SQLite, and all NoSQL exports: parsed only, never loaded into the real server.
- Excel output not opened in desktop Excel by an automated test.
- nginx configuration: generated and checked as text; `nginx -t` has not been run (no nginx on the development machine).

## Needed from the owner
- Public contact email and server log retention period (pages show "Draft" until set).
- Legal review of Privacy Policy and Terms, including the legal entity behind "TetraTrack".
- Brand colours and logo, if TetraTrack already has them (a teal scale is used now).

## Later
- Local builds copy `app/public/py/__pycache__` into `dist/` after Python tests have run. A fresh clone (the VPS build) is not affected. Make the release step exclude it.
- Lengthen the shorter guides before an AdSense application.
- Serve ad pages from a separate origin, so third party scripts can never reach the generator's storage.
