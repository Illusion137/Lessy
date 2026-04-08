#!/bin/bash
# Deploy Lessy to a fresh server
# Run as root: sudo bash deploy.sh

set -e

# Install Node.js (LTS)
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_lts.x | bash -
    apt-get install -y nodejs
fi

# Install yarn
if ! command -v yarn &> /dev/null; then
    npm install -g yarn
fi

# Create a dedicated user (no login shell)
if ! id "lessy" &> /dev/null; then
    useradd -r -d /opt/lessy -s /usr/sbin/nologin lessy
fi

# Sync project to /opt/lessy (exclude .git, node_modules, .env)
mkdir -p /opt/lessy
rsync -a --delete --exclude='.git' --exclude='node_modules' --exclude='.env' . /opt/lessy/
chown -R lessy:lessy /opt/lessy

# Install dependencies
cd /opt/lessy
sudo -u lessy yarn install --production=false

# Install and enable systemd service
cp /opt/lessy/lessy.service /etc/systemd/system/lessy.service
systemctl daemon-reload
systemctl enable lessy
systemctl restart lessy

echo ""
echo "Lessy is running! Useful commands:"
echo "  systemctl status lessy    - check status"
echo "  journalctl -u lessy -f    - tail logs"
echo "  systemctl restart lessy   - restart"
