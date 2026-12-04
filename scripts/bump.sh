#!/bin/sh
# Bump the app version in both places: sw.js (cache name) and app.js (APP_V, used to spot a stale copy and reload).
set -e
cd "$(dirname "$0")/.."
n=$(sed -n "s/^const V = 'de-v\([0-9]*\)'.*/\1/p" public/sw.js); m=$((n + 1))
sed -i "s/const V = 'de-v$n'/const V = 'de-v$m'/" public/sw.js
sed -i "s/const APP_V = 'de-v[0-9]*'/const APP_V = 'de-v$m'/" public/app.js
echo "de-v$m"
