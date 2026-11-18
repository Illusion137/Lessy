#!/bin/bash
# Deploy Lessy on the server
# Run as root from the synced project directory: sudo bash deploy.sh

set -euo pipefail

NODE_VERSION=v24.22.3
NODE_DIR=/opt/node
APP_DIR=/opt/lessy

# Private Node.js for Lessy only, so the system node is left alone
if [ "$("$NODE_DIR/bin/node" --version 2>/dev/null)" != "$NODE_VERSION" ]; then
    tmp=$(mktemp -d)
    tarball="node-$NODE_VERSION-linux-x64.tar.xz"
    curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/$tarball" -o "$tmp/$tarball"
    curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
    (cd "$tmp" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
    rm -rf "$NODE_DIR"
    mkdir -p "$NODE_DIR"
    tar -xJf "$tmp/$tarball" -C "$NODE_DIR" --strip-components=1
    rm -rf "$tmp"
fi
export PATH="$NODE_DIR/bin:$PATH"

# Install yarn into the private node
if ! command -v yarn &> /dev/null; then
    npm install -g yarn@1.22.22
fi

# Create a dedicated user (no login shell)
if ! id "lessy" &> /dev/null; then
    useradd -r -d "$APP_DIR" -s /usr/sbin/nologin lessy
fi

# Sync project to /opt/lessy (keep the database in data/)
mkdir -p "$APP_DIR/data"
rsync -a --delete --exclude='.git' --exclude='node_modules' --exclude='.env' --exclude='/data/' --exclude='.DS_Store' --exclude='/.cache/' . "$APP_DIR/"
chown -R lessy:lessy "$APP_DIR"

# Install dependencies (the youtubei.js fork builds itself and trips engine checks)
cd "$APP_DIR"
sudo -u lessy env PATH="$PATH" HOME="$APP_DIR" YARN_IGNORE_ENGINES=true yarn install --frozen-lockfile --ignore-engines --non-interactive

# Install and enable systemd service
cp "$APP_DIR/lessy.service" /etc/systemd/system/lessy.service
systemctl daemon-reload
systemctl enable lessy
systemctl restart lessy

# nginx site (TLS is added by certbot on first deploy)
SITE=/etc/nginx/sites-available/lessy.sumii.me
if [ ! -f "$SITE" ]; then
    cp "$APP_DIR/nginx/lessy.sumii.me" "$SITE"
    ln -sf "$SITE" /etc/nginx/sites-enabled/lessy.sumii.me
    nginx -t
    systemctl reload nginx
fi

echo ""
echo "Lessy is running! Useful commands:"
echo "  systemctl status lessy    - check status"
echo "  journalctl -u lessy -f    - tail logs"
echo "  systemctl restart lessy   - restart"
