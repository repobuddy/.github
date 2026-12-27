#!/usr/bin/env bash
# Checks the folders of gh-pages a deploy names, before it builds, and prints what the deploy action must not clean.
#
#   FOLDER=<folder> KEEP=<folders> UMBRELLA=<folder> folders.sh
#
# FOLDER is the one the site goes into, empty for the root. KEEP is the ones a root deploy leaves alone.
set -euo pipefail
folder=${FOLDER:-}
umbrella=${UMBRELLA:-}
# The folder at the root that holds the previews: `previews` for `previews/x`, `pr-preview/` or `./previews`.
top=${umbrella#./}
top=${top#/}
top=${top%%/*}
read -r -d '' -a keep <<<"${KEEP:-}" || true

fail() {
	echo "::error::$*" >&2
	exit 1
}
# One folder directly below the root. A path, `..` or a pattern could reach files the caller did not mean.
check() {
	[[ $2 =~ ^[A-Za-z0-9_][A-Za-z0-9._-]*$ ]] || fail "$1 '$2' must be the name of one folder, such as next."
	[ "$2" != "$top" ] || fail "$1 '$2' holds the previews."
}

if [ -n "$folder" ]; then
	[ ${#keep[@]} -eq 0 ] || fail 'keep-folders is for a deploy to the root. A deploy to a folder touches nothing outside it.'
	check folder "$folder"
	exit 0
fi
echo "$umbrella/"
for name in "${keep[@]}"; do
	check keep-folders "$name"
	# The leading slash means the root of gh-pages, so a folder of that name deeper in the site is still cleaned.
	echo "/$name/"
done
