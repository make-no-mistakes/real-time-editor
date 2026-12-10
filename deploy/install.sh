#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Usage: sudo bash install.sh <public-hostname> <release.tar.gz>" >&2
  exit 1
fi
hostname="$1"
archive="$(realpath "$2")"
if [[ ! "$hostname" =~ ^[a-z0-9.-]+$ ]]; then
  echo "Invalid hostname" >&2
  exit 1
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl xz-utils caddy

node_version="v24.24.0"
if [[ ! -x "/opt/node-${node_version}/bin/node" ]]; then
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  cd "$work"
  curl --fail --silent --show-error --location "https://nodejs.org/dist/${node_version}/node-${node_version}-linux-x64.tar.xz" -o node.tar.xz
  curl --fail --silent --show-error --location "https://nodejs.org/dist/${node_version}/SHASUMS256.txt" -o SHASUMS256.txt
  checksum="$(awk "\$2 == \"node-${node_version}-linux-x64.tar.xz\" {print \$1}" SHASUMS256.txt)"
  [[ -n "$checksum" ]]
  printf '%s  node.tar.xz\n' "$checksum" | sha256sum --check
  mkdir -p "/opt/node-${node_version}"
  tar -xJf node.tar.xz -C "/opt/node-${node_version}" --strip-components=1
fi
export PATH="/opt/node-${node_version}/bin:$PATH"
id shared-draft >/dev/null 2>&1 || useradd --system --home-dir /var/lib/shared-draft --shell /usr/sbin/nologin shared-draft
release="/opt/shared-draft/releases/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$release"
tar -xzf "$archive" -C "$release"
cd "$release"
npm ci --omit=dev --ignore-scripts
node --version
test -f dist/index.html
test -f src/server/main.ts
if [[ -f /var/lib/shared-draft/editor.sqlite ]]; then
  install -d -m 0700 /var/backups/shared-draft
  node --input-type=module - "/var/backups/shared-draft/$(date -u +%Y%m%dT%H%M%SZ).sqlite" <<'BACKUP'
import { DatabaseSync, backup } from 'node:sqlite';
import { chmodSync } from 'node:fs';
const db = new DatabaseSync('/var/lib/shared-draft/editor.sqlite', { readOnly: true });
try {
  await backup(db, process.argv[2]);
  chmodSync(process.argv[2], 0o600);
  console.log(`pre_deploy_snapshot=${process.argv[2]}`);
} finally {
  db.close();
}
BACKUP
fi
ln -sfn "$release" /opt/shared-draft/current

cat >/etc/systemd/system/shared-draft.service <<'SERVICE'
[Unit]
Description=Shared Draft collaborative editor
After=network.target

[Service]
Type=simple
User=shared-draft
Group=shared-draft
WorkingDirectory=/opt/shared-draft/current
ExecStart=/opt/node-v24.24.0/bin/node src/server/main.ts
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=DATABASE_PATH=/var/lib/shared-draft/editor.sqlite
StateDirectory=shared-draft
StateDirectoryMode=0700
Restart=on-failure
RestartSec=3
TimeoutStopSec=15
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
UMask=0077
MemoryMax=512M

[Install]
WantedBy=multi-user.target
SERVICE

cat >/etc/caddy/Caddyfile <<CADDY
$hostname {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000
}
CADDY
caddy validate --config /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable shared-draft caddy
systemctl restart shared-draft
systemctl restart caddy
for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:3000/api/health; then
    echo
    echo "Application ready. Verify HTTPS at https://$hostname"
    exit 0
  fi
  sleep 1
done
journalctl -u shared-draft --no-pager -n 40
exit 1
