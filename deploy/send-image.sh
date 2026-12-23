#!/bin/sh
# Builds the image of the commit checked out, keeps a copy of it here, and loads it on the server:
#   send-image.sh <ssh host> <folder> [platform]
# With VERSION it sends again the copy of that version, built before: for a server that has lost it, or to go back.
# The last KEPT copies stay here (5); on the server this one, and the one in use.
set -eu
host=$1
folder=$2
platform=${3:-linux/arm64}
kept=${KEPT:-5}
case $kept in '' | 0* | *[!0-9]*) echo "KEPT is a number from 1" >&2; exit 1 ;; esac

mkdir -p "$folder"
if [ -n "${VERSION:-}" ]; then
  copy=$folder/twentide-$VERSION.tar.gz
  [ -f "$copy" ] || { echo "no copy of $VERSION in $folder" >&2; exit 1; }
else
  cd "$(dirname "$0")/.."
  [ -z "$(git status --porcelain)" ] || { echo "not built: there are changes not committed" >&2; exit 1; }
  VERSION=$(git rev-parse --short=12 HEAD)-${platform##*/}
  copy=$folder/twentide-$VERSION.tar.gz
  partial=$folder/.partial
  trap 'rm -f "$partial" "$partial.gz"' EXIT
  docker buildx build --platform "$platform" -t "twentide:$VERSION" --load .
  docker save -o "$partial" "twentide:$VERSION"
  gzip -f "$partial"
  mv "$partial.gz" "$copy"
  ls -t "$folder" | grep '^twentide-.*\.tar\.gz$' | tail -n +"$((kept + 1))" | while read -r old; do rm -f "$folder/$old"; done
fi

ssh -o BatchMode=yes "$host" 'gunzip | docker load' < "$copy"
# Docker refuses to remove the one in use.
ssh -o BatchMode=yes "$host" "docker images twentide --format '{{.Repository}}:{{.Tag}}' | grep -vxF 'twentide:$VERSION' | xargs -r -n 1 docker rmi 2>/dev/null || true"
echo "TWENTIDE_IMAGE=twentide:$VERSION"
