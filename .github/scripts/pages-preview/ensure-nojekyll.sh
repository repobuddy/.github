#!/usr/bin/env bash
# Puts `.nojekyll` at the root of gh-pages when it is missing. Without it Pages runs Jekyll, which drops folders
# that start with `_`, so a preview written to a fresh branch would load without its `_astro/` styles.
#
#   ensure-nojekyll.sh <remote-url>
#
# With GITHUB_TOKEN set, it authenticates the fetch and the push.
set -euo pipefail
remote=${1:?usage: ensure-nojekyll.sh <remote-url>}

export GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL

if [ -n "${GITHUB_TOKEN:-}" ]; then
	# Through the environment, so the token is in no command line and no config file.
	export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.extraheader"
	GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 | tr -d '\n')"
	export GIT_CONFIG_VALUE_0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work"
cd "$work"

# A preview or a deploy may push between the fetch and the push, so try again on top of it.
for attempt in 1 2 3 4 5; do
	parent=''
	status=0
	git ls-remote --exit-code "$remote" refs/heads/gh-pages >/dev/null || status=$?
	case $status in
		0)
			git fetch -q --depth=1 "$remote" refs/heads/gh-pages
			parent=$(git rev-parse FETCH_HEAD)
			if git cat-file -e "$parent:.nojekyll" 2>/dev/null; then
				echo 'gh-pages has .nojekyll.'
				exit 0
			fi
			git read-tree "$parent"
			;;
		2) git read-tree --empty ;; # no gh-pages branch yet
		*) exit "$status" ;;
	esac
	git update-index --add --cacheinfo "100644,$(git hash-object -w --stdin </dev/null),.nojekyll"
	commit=$(git commit-tree "$(git write-tree)" ${parent:+-p "$parent"} -m 'chore: add .nojekyll')
	if git push -q "$remote" "$commit:refs/heads/gh-pages"; then
		echo 'Added .nojekyll to gh-pages.'
		exit 0
	fi
	echo "Push $attempt lost, trying again."
	sleep "$attempt"
done
echo '::error::Could not add .nojekyll to gh-pages.'
exit 1
