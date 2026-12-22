#!/usr/bin/env bash
# Backup stops only the selected project's API for a consistent SQLite snapshot.
set -euo pipefail
umask 077
action=$1
shift
compose=(docker compose "$@")
case "$action" in
  backup)
    dir=${BACKUP_DIR:-backups}
    mkdir -p -- "$dir"
    out=$(mktemp "$dir/anden-state-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
    running=$("${compose[@]}" ps --status running -q api)
    cleanup() {
      result=$?
      if ((result)); then rm -f -- "$out"; fi
      if [[ -n "$running" ]]; then "${compose[@]}" start api >&2 || exit 1; fi
      exit "$result"
    }
    trap cleanup EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM HUP
    if [[ -n "$running" ]]; then "${compose[@]}" stop api; fi
    "${compose[@]}" run --rm --no-deps -T api python scripts/state_archive.py backup > "$out"
    gzip -t -- "$out"
    echo "Private backup (store encrypted off-host): $out"
    ;;
  restore)
    : "${ARCHIVE:?Set ARCHIVE to a trusted backup file}"
    [[ -z "$("${compose[@]}" ps --status running -q api)" ]] || { echo 'Stop the target API first.' >&2; exit 1; }
    gzip -t -- "$ARCHIVE"
    "${compose[@]}" run --rm --no-deps -T api python scripts/state_archive.py restore < "$ARCHIVE"
    ;;
  *) exit 2 ;;
esac
