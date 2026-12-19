# Shared checks for deploy.sh and rollback.sh. Sourced, never run directly.
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

require_root_dir() {
  [ -n "${DEPLOY_ROOT:-}" ] || die "set DEPLOY_ROOT, for example DEPLOY_ROOT=/var/www/tetratrack-data-generator"
  case "$DEPLOY_ROOT" in
    /*) ;;
    *) die "DEPLOY_ROOT must be an absolute path" ;;
  esac
  case "$DEPLOY_ROOT" in
    *..*) die "DEPLOY_ROOT must not contain .." ;;
    /|/var|/var/|/var/www|/var/www/|/home|/home/|/etc|/etc/*|/usr|/usr/*|/root) die "refusing to use $DEPLOY_ROOT" ;;
  esac
  DEPLOY_ROOT="${DEPLOY_ROOT%/}"
}

# A directory is ours only if `deploy.sh --init` marked it.
require_marker() { [ -f "$DEPLOY_ROOT/.tdg-deploy-root" ] || die "$DEPLOY_ROOT is not initialised (run: DEPLOY_ROOT=$DEPLOY_ROOT ./deploy.sh --init)"; }

current_release() { [ -L "$DEPLOY_ROOT/current" ] && basename "$(readlink "$DEPLOY_ROOT/current")" || true; }

# Atomic switch: build the new link beside the old one, then rename over it.
switch_to() {
  local name="$1"
  [ -f "$DEPLOY_ROOT/releases/$name/index.html" ] || die "release $name is incomplete"
  [ ! -e "$DEPLOY_ROOT/current" ] || [ -L "$DEPLOY_ROOT/current" ] || die "$DEPLOY_ROOT/current exists and is not a symlink"
  rm -f "$DEPLOY_ROOT/current.new"
  ln -s "releases/$name" "$DEPLOY_ROOT/current.new"
  mv -T "$DEPLOY_ROOT/current.new" "$DEPLOY_ROOT/current"
}

confirm() {
  [ "${ASSUME_YES:-0}" = 1 ] && return 0
  local answer
  read -r -p "$1 Type yes to continue: " answer
  [ "$answer" = yes ] || die "cancelled, nothing changed"
}
