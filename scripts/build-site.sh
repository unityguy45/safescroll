#!/usr/bin/env bash
# Builds the GitHub Pages demo (mock feeds + extension download) into dist/site.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist/site && mkdir -p dist/site
cp -r test-feed/. dist/site/
git archive -o dist/safescroll-chrome.zip HEAD:extension
cp dist/safescroll-chrome.zip dist/site/
touch dist/site/.nojekyll
echo "Built dist/site"
