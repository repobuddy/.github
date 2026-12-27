#!/usr/bin/env bash
# Adds a noindex robots tag to each page of the built site that has no robots tag.
# robots.txt cannot do this: for a project site crawlers read only the domain's /robots.txt.
#
#   noindex.sh <built-dir>
set -euo pipefail
count=0
while IFS= read -r -d '' file; do
	if ! grep -qiE '<meta[^>]+name="?robots"?' "$file"; then
		sed -i -E '0,/<head( [^>]*)?>/s##<head\1><meta name="robots" content="noindex">#' "$file"
		count=$((count + 1))
	fi
done < <(find "${1:?usage: noindex.sh <built-dir>}" -type f -name '*.html' -print0)
echo "Added noindex to $count pages."
