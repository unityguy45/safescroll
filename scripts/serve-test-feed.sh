#!/usr/bin/env bash
# Serves the mock Instagram feed at http://localhost:8787 (the extension runs on this origin too).
cd "$(dirname "$0")/../test-feed" && exec python3 -m http.server 8787 --bind 127.0.0.1
