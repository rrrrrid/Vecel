#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  FF Guild Glory Suite — Ubuntu/Debian 24/7 VPS Installer"
echo "============================================================"

if [ "$(id -u)" -ne 0 ]; then
  SUDO="sudo"
else
  SUDO=""
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "[1/6] Project directory: $APP_DIR"

echo "[2/6] Installing Ubuntu system dependencies..."
$SUDO apt-get update -y
$SUDO apt-get install -y curl git unzip ca-certificates python3 python3-pip python3-venv build-essential

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 18 ]; then
  echo "[3/6] Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
else
  echo "[3/6] Node.js already installed: $(node -v)"
fi

echo "[4/6] Installing Python bot runtime dependencies..."
python3 -m pip install --break-system-packages -r "$APP_DIR/bot_engine/requirements.txt" || \
  python3 -m pip install -r "$APP_DIR/bot_engine/requirements.txt"

echo "[5/6] Installing Node.js dependencies & building UI..."
cd "$APP_DIR"
npm install
npm run build

if ! command -v pm2 >/dev/null 2>&1; then
  $SUDO npm install -g pm2
fi

echo "[6/6] Writing PM2 ecosystem.config.cjs..."
cat > "$APP_DIR/ecosystem.config.cjs" << 'EOF'
module.exports = {
  apps: [
    {
      name: "ff-glory-suite",
      script: "npx",
      args: "tsx server.ts",
      cwd: __dirname,
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
      autorestart: true,
      max_restarts: 20,
      restart_delay: 4000,
    },
  ],
};
EOF

echo ""
echo "============================================================"
echo "  Setup Complete! Launch 24/7 with PM2:"
echo "    pm2 start ecosystem.config.cjs"
echo "    pm2 save && pm2 startup"
echo "  Firewall (allow port 3000 if using UFW):"
echo "    sudo ufw allow 3000/tcp"
echo "============================================================"
