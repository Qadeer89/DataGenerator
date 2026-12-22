# Operations

The site is static files. There is no process to keep running and no PM2 entry.

## Health checks (read only)
```bash
curl -sS -o /dev/null -w "%{http_code}\n" https://tetratrack.top/
curl -sS https://tetratrack.top/release.json
(cd /var/www/tetratrack-data-generator/current && sha256sum -c --quiet SHA256SUMS && echo files-ok)
```

## Logs
`/var/log/nginx/tetratrack.top.access.log` and `.error.log` (the old `data.tetratrack.top` logs now only record redirects). They hold IP address, user agent, path and time, never schemas or generated data (nothing is sent). Check the server's logrotate policy (`cat /etc/logrotate.d/nginx`), then put that period into `LOG_RETENTION` so the Privacy Policy states it.

## Maintenance
Monthly: `npm audit`, certificate expiry, disk space in `releases/` and `backups/`. Nothing prunes old releases; remove them by hand, one explicit directory at a time.
