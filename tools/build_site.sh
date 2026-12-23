#!/bin/sh
# Put the phone-only version in _site/, ready for any web host. usage: tools/build_site.sh [version]
set -eu
cd "$(dirname "$0")/.."
v=${1:-$(cat static/* | cksum | tr ' ' '-')}
rm -rf _site
cp -R static _site
sed "s/__VERSION__/$v/" static/sw.js > _site/sw.js
echo "built _site, version $v"
