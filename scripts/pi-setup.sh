#!/bin/bash
# MagicMirror³ Raspberry Pi Setup Script
# Run this on a fresh Raspberry Pi OS (64-bit, Desktop) install via SSH:
#   curl -sL https://raw.githubusercontent.com/seanps/MagicMirror/master/scripts/pi-setup.sh | bash
# Or copy it over and run: bash pi-setup.sh

set -euo pipefail

echo "========================================="
echo " MagicMirror³ Pi Setup"
echo "========================================="

# --- System update ---
echo ""
echo "[1/6] Updating system packages..."
sudo apt update && sudo apt upgrade -y

# wlr-randr drives display sleep/wake for the displaypower module under Wayland.
# The vcgencmd fallback no longer controls display power on Pi 4/5.
sudo apt install -y wlr-randr || echo "       wlr-randr unavailable; displaypower will fall back."

# --- Node.js 22 ---
echo ""
echo "[2/6] Installing Node.js 22..."
if command -v node &>/dev/null && [[ "$(node -v)" == v22* || "$(node -v)" == v23* || "$(node -v)" == v24* || "$(node -v)" == v25* ]]; then
    echo "       Node.js $(node -v) already installed, skipping."
else
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt install -y nodejs
    echo "       Installed Node.js $(node -v)"
fi

# --- Clone repo ---
echo ""
echo "[3/6] Cloning MagicMirror³..."
MIRROR_DIR="$HOME/MagicMirror"
if [ -d "$MIRROR_DIR" ]; then
    echo "       $MIRROR_DIR already exists, pulling latest..."
    cd "$MIRROR_DIR"
    git pull origin master
else
    git clone https://github.com/seanps/MagicMirror.git "$MIRROR_DIR"
    cd "$MIRROR_DIR"
fi

# --- Install dependencies ---
echo ""
echo "[4/6] Installing dependencies (production only)..."
npm run install-mm

# --- Config check ---
echo ""
echo "[5/6] Checking config..."
if [ ! -f "$MIRROR_DIR/config/config.js" ]; then
    echo "       WARNING: No config.js found!"
    echo "       Copy your config from your Mac:"
    echo "         scp ~/Developer/magicmirror3/MagicMirror/config/config.js $(whoami)@$(hostname).local:~/MagicMirror/config/"
    echo "         scp ~/Developer/magicmirror3/MagicMirror/config/custom.css $(whoami)@$(hostname).local:~/MagicMirror/config/"
    echo ""
    echo "       Or copy the sample and edit:"
    echo "         cp config/config.js.sample config/config.js"
else
    echo "       config.js found."
fi

# --- pm2 auto-start ---
echo ""
echo "[6/6] Setting up auto-start with pm2..."
if ! command -v pm2 &>/dev/null; then
    sudo npm install -g pm2
fi

# Stop existing instance if running
pm2 delete magicmirror 2>/dev/null || true

# Detect display server.
# WAYLAND_DISPLAY is not set in an SSH session, so ask logind what the seat is
# actually running rather than trusting this shell's environment.
SESSION_TYPE="$(loginctl show-session "$(loginctl list-sessions --no-legend 2>/dev/null | awk '$NF ~ /seat/ || $0 ~ /seat0/ {print $1; exit}')" -p Type --value 2>/dev/null || true)"
if [ -z "$SESSION_TYPE" ]; then
    # No graphical session to inspect (headless boot, first run). Raspberry Pi OS
    # Bookworm and later default to Wayland/labwc.
    if grep -qE 'VERSION_ID="1[2-9]"' /etc/os-release 2>/dev/null; then
        SESSION_TYPE="wayland"
    else
        SESSION_TYPE="x11"
    fi
    echo "       No active graphical session; inferring '$SESSION_TYPE' from OS version."
fi

if [ "$SESSION_TYPE" = "wayland" ]; then
    START_SCRIPT="start"
    echo "       Detected Wayland — using 'npm run start'"
else
    START_SCRIPT="start:x11"
    echo "       Detected X11 — using 'npm run start:x11'"
fi

# Validate config before handing it to pm2, so a syntax error surfaces here
# instead of as a restart loop.
echo ""
echo "       Validating config..."
if [ -f "$MIRROR_DIR/config/config.js" ]; then
    npm run config:check || {
        echo "       Config check FAILED — fix config/config.js before starting."
        exit 1
    }
fi

# Register with pm2.
# Pass npm as the executable with args after `--`; a quoted "npm run start"
# string is treated as a script path by pm2 and fails to resolve.
cd "$MIRROR_DIR"
# The Pi's GPU handles compositing better than the CPU does, and MagicMirror
# disables hardware acceleration unless this is set.
ELECTRON_ENABLE_GPU=1 pm2 start npm --name magicmirror -- run "$START_SCRIPT"
pm2 save

# Set pm2 to start on boot. `pm2 startup` prints a sudo command for the operator
# to run; piping it to a non-root shell fails, so invoke the sudo form directly.
echo ""
echo "       Setting pm2 to start on boot..."
sudo env PATH="$PATH" pm2 startup systemd -u "$(whoami)" --hp "$HOME"
pm2 save

echo ""
echo "========================================="
echo " Setup complete!"
echo "========================================="
echo ""
echo " Mirror dir:  $MIRROR_DIR"
echo " Node:        $(node -v)"
echo " npm:         $(npm -v)"
echo " Auto-start:  pm2 (magicmirror)"
echo ""
echo " Commands:"
echo "   pm2 status              — check if running"
echo "   pm2 logs magicmirror    — view logs"
echo "   pm2 restart magicmirror — restart after config change"
echo "   pm2 stop magicmirror    — stop the mirror"
echo ""
echo " If you haven't copied your config yet, run from your Mac:"
echo "   scp ~/Developer/magicmirror3/MagicMirror/config/config.js $(whoami)@$(hostname).local:~/MagicMirror/config/"
echo "   scp ~/Developer/magicmirror3/MagicMirror/config/custom.css $(whoami)@$(hostname).local:~/MagicMirror/config/"
echo ""
echo " Then: pm2 restart magicmirror"
echo ""
