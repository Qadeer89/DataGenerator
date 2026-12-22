# TetraTrack Test Data Generator

Static web app that creates synthetic test data in the browser (Pyodide in a web worker). Production address: https://tetratrack.top (`data.tetratrack.top` redirects to it)
No backend, no database, nothing generated is uploaded.

| Folder | Contents |
|---|---|
| `app/` | source, tests, build and release scripts |
| `deploy/` | nginx server blocks, deploy and rollback scripts |
| `docs/` | architecture, security, deployment, SEO and phase reports |
| `phase0/`, `legacy/`, `backups/` | history, kept unchanged |

Start here: [local development](docs/deployment/LOCAL_DEVELOPMENT.md), [release process](docs/deployment/RELEASE_PROCESS.md), [VPS deployment](docs/deployment/VPS_DEPLOYMENT.md), [open items](docs/BACKLOG.md).
