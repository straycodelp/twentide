#!/bin/sh
# Takes a backup of the service to this machine, encrypted as it comes, and keeps the last ones. For cron:
#   0 5 * * * fetch-backup.sh <ssh host> <folder>
# On the server the key of <ssh host> may do this alone; in authorized_keys, before the key:
#   restrict,command="docker exec <container> node /app/packages/server/dist/service.mjs backup"
# With PING_URL, that address is asked for after each whole backup: what watches it says when one is missing.
set -eu
umask 077
host=$1
folder=$2
kept=${KEPT:-30}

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
# The names sort by date.
ls "$folder" | grep '^twentide-.*\.tar\.age$' | sort -r | tail -n +"$((kept + 1))" | while read -r old; do rm -f "$folder/$old"; done

[ "$status" -eq 0 ] || exit "$status"
[ -z "${PING_URL:-}" ] || curl -fsS -m 30 -o /dev/null "$PING_URL"
