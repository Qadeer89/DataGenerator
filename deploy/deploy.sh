#!/usr/bin/env bash
# Publishes a release archive made by `npm run release`. Touches only $DEPLOY_ROOT. No nginx, PM2 or package commands.
#   DEPLOY_ROOT=/var/www/tetratrack-data-generator ./deploy.sh --init
#   DEPLOY_ROOT=/var/www/tetratrack-data-generator ./deploy.sh path/to/tetratrack-data-generator-<ver>-<sha>.tar.gz
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib.sh"
require_root_dir

if [ "${1:-}" = --init ]; then
  if [ -e "$DEPLOY_ROOT" ] && [ -n "$(ls -A "$DEPLOY_ROOT")" ] && [ ! -f "$DEPLOY_ROOT/.tdg-deploy-root" ]; then
    die "$DEPLOY_ROOT is not empty and was not created by this script"
  fi
  mkdir -p "$DEPLOY_ROOT/releases" "$DEPLOY_ROOT/backups" "$DEPLOY_ROOT/acme"
  touch "$DEPLOY_ROOT/.tdg-deploy-root"
  chmod 755 "$DEPLOY_ROOT" "$DEPLOY_ROOT/releases" "$DEPLOY_ROOT/acme"
  chmod 700 "$DEPLOY_ROOT/backups"
  echo "initialised $DEPLOY_ROOT"
  exit 0
fi

ARCHIVE="${1:-}"
[ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ] || die "give the release archive (.tar.gz) as the argument"
case "$ARCHIVE" in *.tar.gz) ;; *) die "not a .tar.gz release archive (source folders cannot be deployed)" ;; esac
[ -f "$ARCHIVE.sha256" ] || die "missing $ARCHIVE.sha256"
require_marker

(cd "$(dirname "$ARCHIVE")" && sha256sum -c --quiet "$(basename "$ARCHIVE").sha256") || die "archive checksum does not match"
# No absolute paths, parent references, links or devices.
if tar -tzf "$ARCHIVE" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then die "archive contains unsafe paths"; fi
if tar -tvzf "$ARCHIVE" | grep -Evq '^[-d]'; then die "archive contains links or special files"; fi

STAGING="$(mktemp -d "$DEPLOY_ROOT/releases/.staging-XXXXXX")"
trap 'rm -rf -- "$STAGING"' EXIT
tar -xzf "$ARCHIVE" -C "$STAGING" --no-same-owner
for f in index.html generator/index.html 404.html runtime/manifest.json release.json SHA256SUMS; do
  [ -f "$STAGING/$f" ] || die "not a built release: $f is missing"
done
[ ! -e "$STAGING/package.json" ] && [ ! -e "$STAGING/src" ] || die "this looks like source code, not a build"
(cd "$STAGING" && sha256sum -c --quiet SHA256SUMS) || die "a file inside the archive does not match its checksum"
if grep -q '"dirty": true' "$STAGING/release.json" && [ "${ALLOW_DIRTY:-0}" != 1 ]; then die "built from uncommitted changes"; fi
find "$STAGING" -type d -exec chmod 755 {} +
find "$STAGING" -type f -exec chmod 644 {} +

COMMIT="$(sed -n 's/.*"commit": "\([0-9a-f]\{8\}\).*/\1/p' "$STAGING/release.json")"
NAME="$(date -u +%Y%m%d-%H%M%S)-${COMMIT:-unknown}"
PREVIOUS="$(current_release)"
[ ! -e "$DEPLOY_ROOT/releases/$NAME" ] || die "release $NAME already exists, wait a second and retry"

confirm "Publish $NAME to $DEPLOY_ROOT (current: ${PREVIOUS:-none})."
if [ -n "$PREVIOUS" ]; then
  tar -czf "$DEPLOY_ROOT/backups/$NAME-before.tar.gz" -C "$DEPLOY_ROOT/releases/$PREVIOUS" .
fi
mv "$STAGING" "$DEPLOY_ROOT/releases/$NAME"
chmod 755 "$DEPLOY_ROOT/releases/$NAME"
switch_to "$NAME"
printf '%s deploy %s previous=%s\n' "$(date -u +%FT%TZ)" "$NAME" "${PREVIOUS:-none}" >> "$DEPLOY_ROOT/deploy.log"

echo
echo "Deployed:  $NAME"
echo "Previous:  ${PREVIOUS:-none}"
echo "Files:     $(find "$DEPLOY_ROOT/releases/$NAME" -type f | wc -l)"
[ -z "$PREVIOUS" ] || echo "Rollback:  DEPLOY_ROOT=$DEPLOY_ROOT ./rollback.sh $PREVIOUS"
echo "Old releases are never removed automatically."
