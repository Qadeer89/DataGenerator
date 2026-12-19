#!/usr/bin/env bash
# Local rehearsal of deploy.sh and rollback.sh in a temporary directory. Safe to run anywhere with bash and GNU tools.
# On Windows Git Bash it needs MSYS=winsymlinks:sys (set below).
export MSYS=winsymlinks:sys ASSUME_YES=1
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"
trap 'rm -rf -- "$T"' EXIT
export DEPLOY_ROOT="$T/www/site"
FAILS=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; FAILS=$((FAILS+1)); fi; }

make_release() { # name marker
  local d="$T/build-$1"
  mkdir -p "$d/generator" "$d/runtime"
  echo "$2" > "$d/index.html"; echo g > "$d/generator/index.html"; echo n > "$d/404.html"; echo '{}' > "$d/runtime/manifest.json"
  printf '{\n  "commit": "%s",\n  "dirty": false\n}\n' "$3" > "$d/release.json"
  (cd "$d" && find . -type f ! -name SHA256SUMS | sed 's#^\./##' | xargs sha256sum > SHA256SUMS)
  tar -czf "$T/$1.tar.gz" -C "$d" .
  (cd "$T" && sha256sum "$1.tar.gz" > "$1.tar.gz.sha256")
}
make_release a one aaaaaaaa0000
make_release b two bbbbbbbb0000

check "refuses an unset DEPLOY_ROOT" '! DEPLOY_ROOT= "$HERE/deploy.sh" --init >/dev/null 2>&1'
check "refuses /var/www" '! DEPLOY_ROOT=/var/www "$HERE/deploy.sh" --init >/dev/null 2>&1'
check "refuses an uninitialised target" '! "$HERE/deploy.sh" "$T/a.tar.gz" >/dev/null 2>&1'
mkdir -p "$T/other" && echo keep > "$T/other/file"
check "refuses to adopt a non-empty directory" '! DEPLOY_ROOT="$T/other" "$HERE/deploy.sh" --init >/dev/null 2>&1'
check "init" '"$HERE/deploy.sh" --init >/dev/null'
check "first deploy" '"$HERE/deploy.sh" "$T/a.tar.gz" >/dev/null && [ "$(cat "$DEPLOY_ROOT/current/index.html")" = one ]'
FIRST="$(basename "$(readlink "$DEPLOY_ROOT/current")")"
sleep 1
check "second deploy switches and backs up" '"$HERE/deploy.sh" "$T/b.tar.gz" >/dev/null && [ "$(cat "$DEPLOY_ROOT/current/index.html")" = two ] && ls "$DEPLOY_ROOT"/backups/*-before.tar.gz >/dev/null'
cp "$T/a.tar.gz" "$T/bad.tar.gz"; echo "0000000000000000000000000000000000000000000000000000000000000000  bad.tar.gz" > "$T/bad.tar.gz.sha256"
check "bad checksum keeps the live release" '! "$HERE/deploy.sh" "$T/bad.tar.gz" >/dev/null 2>&1 && [ "$(cat "$DEPLOY_ROOT/current/index.html")" = two ]'
check "refuses a source folder" '! "$HERE/deploy.sh" "$HERE" >/dev/null 2>&1'
echo tampered > "$T/build-a/index.html"; tar -czf "$T/t.tar.gz" -C "$T/build-a" .; (cd "$T" && sha256sum t.tar.gz > t.tar.gz.sha256)
check "tampered content is rejected, no staging left" '! "$HERE/deploy.sh" "$T/t.tar.gz" >/dev/null 2>&1 && [ -z "$(ls -A "$DEPLOY_ROOT/releases" | grep staging)" ]'
check "rollback" '"$HERE/rollback.sh" "$FIRST" >/dev/null && [ "$(cat "$DEPLOY_ROOT/current/index.html")" = one ]'
check "rollback refuses unknown names" '! "$HERE/rollback.sh" ../x >/dev/null 2>&1'
echo "$FAILS failure(s)"
[ "$FAILS" = 0 ]
