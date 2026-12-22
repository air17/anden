#!/usr/bin/env bash
# Existing reference host only. Run a separately reviewed, root-owned copy.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
root=/srv/anden
target=${1:?Pass the absolute retained release recorded before migration}
[[ "$target" =~ ^/srv/anden/[a-f0-9]{40}-[0-9]+-[0-9]+$ ]]
[[ -d "$target" && ! -L "$target" && -d "$target/public" && -f "$target/compose.yaml" && -f "$target/image.env" ]]
img="anden-backend:${target##*/}"
[[ "$(cat "$target/image.env")" == "IMAGE=$img" ]]
docker image inspect "$img" >/dev/null
systemctl stop anden-deploy.timer anden-deploy.path
deadline=$((SECONDS+630))
while :; do
  state=$(systemctl show --property=ActiveState --value anden-deploy.service)
  jobs=$(systemctl list-jobs --no-legend --no-pager anden-deploy.service)
  if [[ -z "$jobs" && ( "$state" = inactive || "$state" = failed ) ]]; then break; fi
  (( SECONDS < deadline )) || { echo 'Deployment has not drained; no switch performed.' >&2; exit 1; }
  sleep 2
done
exec 9>>"$root/lock"
flock -w 30 9
[[ ! -e "$root/.pending-switch.json" ]] || { echo 'Unresolved deployment journal; recover before manual cutback.' >&2; exit 1; }
# Check again under the same lock as publication/retention.
[[ -d "$target/public" && -f "$target/compose.yaml" && "$(cat "$target/image.env")" == "IMAGE=$img" ]]
docker image inspect "$img" >/dev/null
tmp=$(mktemp -d "$root/.rollback.XXXXXX")
trap 'rmdir "$tmp" 2>/dev/null || true' EXIT
ln -s "$target" "$tmp/current"
mv -Tf "$tmp/current" "$root/current"
systemctl restart anden.service
curl -fsS --max-time 5 http://127.0.0.1:8788/api/stations >/dev/null
curl -fsS --max-time 5 http://127.0.0.1:8788/api/renfe/stations >/dev/null
echo 'Cutback complete. Verify release and TLS; deploy triggers deliberately remain stopped.'
