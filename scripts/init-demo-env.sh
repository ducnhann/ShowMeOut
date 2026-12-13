#!/bin/sh
# Creates .env.demo with fresh secrets, or fills in the ones still empty. It never changes a value and prints none.
set -eu
cd "$(dirname "$0")/.."
umask 077
[ -f .env.demo ] || cp .env.demo.example .env.demo
chmod 600 .env.demo
fill() { sed -i "s|^$1=\$|$1=$2|" .env.demo; }
for name in POSTGRES_PASSWORD APP_DB_PASSWORD RETAILER_DB_PASSWORD DEMO_SHOP_DB_PASSWORD RETAILER_TOKEN CATALOG_ADAPTER_TOKEN; do
  fill "$name" "$(openssl rand -hex 24)"
done
fill SOURCE_SECRETS_KEY "$(openssl rand -base64 32)"
# A random version 4 UUID.
fill TENANT_ID "$(openssl rand -hex 16 | sed -E 's/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/\1-\2-4\3-a\4-\5/')"
echo 'Still empty in .env.demo:'
grep -E '^[A-Z_]+=$' .env.demo || true
