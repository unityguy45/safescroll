#!/usr/bin/env bash
# Serves the mock Instagram feed at http://localhost:8787 (the extension runs on this origin too).
# BIND=0.0.0.0 ./scripts/serve-test-feed.sh lets a phone on the same Wi-Fi reach it.
cd "$(dirname "$0")/../test-feed" && exec python3 -m http.server 8787 --bind "${BIND:-127.0.0.1}"
