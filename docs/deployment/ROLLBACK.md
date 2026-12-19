# Rollback

## Previous release (ROLLBACK)
Switches the `current` link only; no nginx reload needed.
```bash
export DEPLOY_ROOT=/var/www/tetratrack-data-generator
~/tdg-deploy/rollback.sh --list
~/tdg-deploy/rollback.sh <release-name>
```

## Take the site offline (ROLLBACK)
Removes only this site's link, leaving the file and every other site.
```bash
sudo rm /etc/nginx/sites-enabled/data.tetratrack.top.conf
sudo nginx -t && sudo systemctl reload nginx
```
With the `conf.d` layout rename the file instead: `sudo mv /etc/nginx/conf.d/data.tetratrack.top.conf{,.disabled}`.

## Restore from a backup archive (ROLLBACK)
Only if a release directory was damaged: extract `backups/<name>-before.tar.gz` into a new directory under `releases/`, then `rollback.sh <that name>`.
