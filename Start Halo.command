#!/bin/bash
# Runs Halo on a Mac from this folder. Needs Node.js (https://nodejs.org).
# First time: open Terminal, type  bash  and a space, drag this file in, press Return.
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null 2>&1; then
  echo "Halo needs Node.js. Install it from https://nodejs.org, then run this again."
  read -r -p "Press Return to close."
  exit 1
fi
if [ ! -x node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ]; then
  echo "First run: installing Halo's parts (a minute or two)..."
  rm -rf node_modules
  npm install || { read -r -p "Install failed. Press Return to close."; exit 1; }
fi
echo "Starting Halo. It lives in the menu bar (top right)."
nohup npx electron . >/dev/null 2>&1 &
