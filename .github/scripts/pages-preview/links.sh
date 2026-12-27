#!/usr/bin/env bash
# Keeps the links of a site published into a folder of gh-pages inside that folder. See preview-links.mjs.
#
#   DIR=<built-dir> FOLDER_BASE=<base> MAIN_BASE=<base> ORIGIN=<origin, or empty> OWNER_ORIGIN=<origin> links.sh
set -euo pipefail
origin=${ORIGIN:-}
if [ -z "$origin" ] && [ -f "$DIR/CNAME" ]; then origin="https://$(tr -d '[:space:]' <"$DIR/CNAME")"; fi
node "$(dirname "${BASH_SOURCE[0]}")/preview-links.mjs" "$DIR" "$FOLDER_BASE" "$MAIN_BASE" "${origin:-$OWNER_ORIGIN}"
