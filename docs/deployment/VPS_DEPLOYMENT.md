# VPS deployment runbook

Run these yourself over SSH. The server is shared: nothing here touches PM2, other sites, packages or the default site.
Values to discover are written as `<...>`. Labels: **READ-ONLY**, **SAFE PREPARATION** (new files only), **PRODUCTION CHANGE**, **ROLLBACK**.
Target directory below: `/var/www/tetratrack-data-generator` (change it everywhere, including the nginx file, if you choose another).

## A. Discovery (READ-ONLY)
```bash
cat /etc/os-release
nginx -v
sudo nginx -t
ls -l /etc/nginx /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null
sudo nginx -T 2>/dev/null | grep -nE "server_name|listen|include|ssl_certificate "
sudo ss -ltnp | grep -E ":80 |:443 "
command -v certbot && sudo certbot certificates
df -h /var/www
pm2 list
```
`pm2 list` is only to note what must keep running. Stop if `nginx -t` already fails: fix that first, it is not caused by this site.

## B. DNS (READ-ONLY)
```bash
curl -4 -s https://ifconfig.me; echo
getent hosts data.tetratrack.top
```
Create an `A` record `data` pointing to the server address at your DNS provider (and `AAAA` only if the server serves IPv6). If the provider proxies traffic (for example Cloudflare), check its TLS mode and turn off features that inject scripts.

## C. Directories (SAFE PREPARATION)
Copy the scripts from your PC (Windows PowerShell, repository root):
```powershell
scp -r deploy <user>@<server>:~/tdg-deploy
```
On the server:
```bash
chmod +x ~/tdg-deploy/*.sh
sudo install -d -o "$USER" -g "$USER" -m 755 /var/www/tetratrack-data-generator
export DEPLOY_ROOT=/var/www/tetratrack-data-generator
~/tdg-deploy/deploy.sh --init
```

## D. Repository on the server (not needed)
The server never builds and needs no Node. If you prefer git over `scp` for the scripts: `git clone https://github.com/Qadeer89/DataGenerator.git ~/tdg-repo` (SAFE PREPARATION) and use `~/tdg-repo/deploy`.

## E. Deliver and publish the build
On your PC, after `npm run release` (RELEASE_PROCESS.md), from `app`:
```powershell
scp release\tetratrack-data-generator-<version>-<commit>.tar.gz release\tetratrack-data-generator-<version>-<commit>.tar.gz.sha256 <user>@<server>:~/
```
**PRODUCTION CHANGE** (verifies the archive, creates a new release directory, backs up the previous one, switches the `current` link):
```bash
export DEPLOY_ROOT=/var/www/tetratrack-data-generator
~/tdg-deploy/deploy.sh ~/tetratrack-data-generator-<version>-<commit>.tar.gz
```
Until section F is done nothing is served yet.

## F. First certificate and nginx (PRODUCTION CHANGE)
Adds one new site file. Layout A uses `sites-available` + `sites-enabled`; if the server only includes `conf.d`, copy to `/etc/nginx/conf.d/` and skip the `ln`. Make sure no file of this name exists:
```bash
ls /etc/nginx/sites-available/data.tetratrack.top.conf /etc/nginx/conf.d/data.tetratrack.top.conf 2>/dev/null
sudo cp ~/tdg-deploy/nginx/data.tetratrack.top.http-only.conf /etc/nginx/sites-available/data.tetratrack.top.conf
sudo ln -s /etc/nginx/sites-available/data.tetratrack.top.conf /etc/nginx/sites-enabled/data.tetratrack.top.conf
```
## G. Validate, then reload
```bash
sudo nginx -t && sudo systemctl reload nginx
```
If `nginx -t` fails, nothing is reloaded; remove the link (section K) and stop.

## H. Certificate (PRODUCTION CHANGE)
Use whatever the other sites use. If section A showed an existing certificate that covers `data.tetratrack.top` (for example a wildcard), use its paths and request nothing. With certbot:
```bash
sudo certbot certonly --webroot -w /var/www/tetratrack-data-generator/acme -d data.tetratrack.top
```
`certonly` does not edit nginx files. Then install the full site (the two paths come from certbot's output):
```bash
sudo cp ~/tdg-deploy/nginx/data.tetratrack.top.conf /etc/nginx/sites-available/data.tetratrack.top.conf
sudo sed -i "s#__SSL_CERTIFICATE__#<full path to fullchain.pem>#; s#__SSL_CERTIFICATE_KEY__#<full path to privkey.pem>#" /etc/nginx/sites-available/data.tetratrack.top.conf
sudo nginx -t && sudo systemctl reload nginx
```
Check renewal (READ-ONLY dry run): `sudo certbot renew --cert-name data.tetratrack.top --dry-run`. Renewed certificates need an nginx reload; check that a deploy hook or timer does it.

## I. HTTPS verification (READ-ONLY)
```bash
curl -sSI http://data.tetratrack.top/ | head -5
curl -sSI https://data.tetratrack.top/generator/ | grep -iE "^HTTP|content-security|strict-transport|cache-control"
echo | openssl s_client -connect data.tetratrack.top:443 -servername data.tetratrack.top 2>/dev/null | openssl x509 -noout -subject -enddate
```

## J. Smoke tests (READ-ONLY)
```bash
B=https://data.tetratrack.top
for p in / /generator/ /guides/ /formats/ /privacy-policy/ /sitemap.xml /robots.txt; do echo "$p $(curl -s -o /dev/null -w '%{http_code}' $B$p)"; done   # all 200
curl -s -o /dev/null -w '%{http_code}\n' $B/does-not-exist        # 404
curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/              # 405
curl -sI $B/runtime/pyodide.asm.wasm | grep -i content-type       # application/wasm
curl -sI $B/runtime/pyodide.mjs | grep -i content-type            # text/javascript
curl -s $B/release.json                                           # expected version and commit
pm2 list                                                          # unchanged
```
Then in a browser: open the generator, wait for "Engine ready", download a CSV, and confirm in developer tools that there are no console errors and no request to another host. Open one other site on this server to confirm it still works.

## K. Rollback
See ROLLBACK.md.
