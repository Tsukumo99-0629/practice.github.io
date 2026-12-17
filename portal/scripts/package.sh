#!/usr/bin/env bash
# 配布用 zip を作る（node_modules を除いた、そのまま静的ホスティングに置ける形）
set -e
cd "$(dirname "$0")/.."
[ -d vendor/three ] || ./scripts/vendor.sh
rm -f portal-ar.zip
zip -qr portal-ar.zip index.html config.js css src vendor videos README.md
echo "portal-ar.zip を作成しました ($(du -h portal-ar.zip | cut -f1))"
