#!/bin/sh
# Takes a backup of the service to this machine, encrypted as it comes, and keeps the last ones. For cron:
#   0 5 * * * fetch-backup.sh <ssh host> <folder>
# On the server the key of <ssh host> may do this alone; in authorized_keys, before the key:
#   restrict,command="docker exec twentide-service-1 node /app/packages/server/dist/service.mjs backup"
# At most KEPT copies (30) and KEPT_MB megabytes in all (10240): the oldest go first, the new one never.
# With PING_URL, that address is asked for after each whole backup: what watches it says when one is missing.
set -eu
umask 077
host=$1
folder=$2
kept=${KEPT:-30}
kept_mb=${KEPT_MB:-10240}
for number in "$kept" "$kept_mb"; do
  case $number in '' | 0* | *[!0-9]*) echo "KEPT and KEPT_MB are numbers from 1" >&2; exit 1 ;; esac
done

mkdir -p "$folder"
partial=$folder/.partial
trap 'rm -f "$partial"' EXIT

# 3: whole, with a campaign that cannot be read. Kept, and said.
status=0
ssh -o BatchMode=yes -o ConnectTimeout=30 "$host" backup > "$partial" || status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 3 ]; then
  echo "no backup: ssh ended with $status" >&2
  exit 1
fi
[ "$(head -c 21 "$partial")" = "age-encryption.org/v1" ] || { echo "no backup: what came is not one" >&2; exit 1; }

mv "$partial" "$folder/twentide-$(date -u +%Y-%m-%dT%H%M%SZ).tar.age"
# The names sort by date. Once one does not fit, those older than it go too.
count=0
total=0
full=
for copy in $(ls "$folder" | grep '^twentide-.*\.tar\.age$' | sort -r); do
  count=$((count + 1))
  total=$((total + $(wc -c < "$folder/$copy")))
  [ "$total" -le $((kept_mb * 1024 * 1024)) ] || full=yes
  if [ "$count" -gt "$kept" ] || [ -n "$full" ]; then
    if [ "$count" -eq 1 ]; then
      echo "the new backup alone is over $kept_mb MB: it is the only one kept" >&2
    else
      rm -f "$folder/$copy"
    fi
  fi
done

[ "$status" -eq 0 ] || exit "$status"
[ -z "${PING_URL:-}" ] || curl -fsS -m 30 -o /dev/null "$PING_URL"
