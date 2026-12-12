#!/usr/bin/env bash
# Writes extension/config.local.json (gitignored) from $ORIANE_API_KEY or ~/.config/teen-shield/oriane_key.
set -euo pipefail
cd "$(dirname "$0")/.."
KEY="${ORIANE_API_KEY:-}"
if [ -z "$KEY" ] && [ -f "$HOME/.config/teen-shield/oriane_key" ]; then KEY="$(cat "$HOME/.config/teen-shield/oriane_key")"; fi
if [ -z "$KEY" ]; then echo "Set ORIANE_API_KEY first" >&2; exit 1; fi
python3 -c 'import json,sys; json.dump({"orianeApiKey": sys.argv[1]}, open("extension/config.local.json","w"))' "$KEY"
echo "Wrote extension/config.local.json (gitignored)"
