# Privacy architecture

User-facing statement: "Your test data is generated and processed locally in your browser. It is not uploaded to our servers."
It does not cover browser extensions, software on the user's device or whoever controls the computer.

| Data | Where it lives |
|---|---|
| Schema and settings | page memory; a file only if the user saves it |
| Generated rows | web worker, then the chosen file, or OPFS staging that is removed after download |
| Server | static files and ordinary access logs (IP, user agent, path, time) |
| Local storage | only the advertising consent choice, and only when ads are enabled |

Enforcement: strict CSP (`connect-src 'self'`, `form-action 'none'`), no analytics, no remote error reporting, self-hosted runtime with sha256 manifest, privacy canary tests in `app/tests/e2e`, static scan for dynamic code execution.

Advertising (off in production builds today): guide pages only, looser CSP, nothing from Google before consent, leftover export files removed first. Third party scripts on the same origin could still read origin storage, so a separate origin is the stronger design (BACKLOG.md).
