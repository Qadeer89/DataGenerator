#!/usr/bin/env bash
# Points `current` back at an earlier release.
#   DEPLOY_ROOT=... ./rollback.sh --list
#   DEPLOY_ROOT=... ./rollback.sh <release-name>
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib.sh"
require_root_dir
require_marker
CURRENT="$(current_release)"
if [ "${1:-}" = --list ] || [ -z "${1:-}" ]; then
  for d in "$DEPLOY_ROOT"/releases/*/; do
    [ -d "$d" ] || continue
    n="$(basename "$d")"
    if [ "$n" = "$CURRENT" ]; then echo "$n  (current)"; else echo "$n"; fi
  done
  exit 0
fi
case "$1" in */*|.*) die "give a release name from --list" ;; esac
[ -d "$DEPLOY_ROOT/releases/$1" ] || die "no release named $1"
[ "$1" != "$CURRENT" ] || die "$1 is already current"
confirm "Switch $DEPLOY_ROOT from ${CURRENT:-none} to $1."
switch_to "$1"
printf '%s rollback %s previous=%s\n' "$(date -u +%FT%TZ)" "$1" "${CURRENT:-none}" >> "$DEPLOY_ROOT/deploy.log"
echo "Now serving $1. To undo: ./rollback.sh ${CURRENT:-<name>}"
