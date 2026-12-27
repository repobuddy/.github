#!/usr/bin/env bash
# Prints the base paths of a site that is published into a folder of gh-pages, as step outputs.
#
#   REPO=<owner>/<repo> OWNER=<owner> BASE_PATH=<main base, or empty> FOLDER=pr-preview/pr-7 base.sh
set -euo pipefail
owner=$(printf '%s' "${OWNER:?}" | tr '[:upper:]' '[:lower:]')
name=${REPO#*/}
if [ -n "${BASE_PATH:-}" ]; then
	base=$BASE_PATH
elif [ "$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]')" = "$owner.github.io" ]; then
	base=/
else
	base="/$name/"
fi
case "$base" in /*/ | /) ;; *)
	echo "::error::base-path '$base' must start and end with /" >&2
	exit 1
	;;
esac
echo "folder=${base}${FOLDER:?}/"
echo "main=$base"
echo "owner-origin=https://${owner}.github.io"
