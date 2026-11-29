#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 ]]; then
    echo "Usage: scripts/sync-dashboard.sh /path/to/sites-source-checkout" >&2
    exit 2
fi

source_dir=$1
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source_rev=$(git -C "$source_dir" rev-parse --verify HEAD)
git -C "$source_dir" cat-file -e "$source_rev:dist/index.html"
if [[ -n $(git -C "$repo_dir" status --porcelain -- dashboard) ]]; then
    echo "Commit or set aside existing dashboard changes before syncing." >&2
    exit 1
fi

snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
git -C "$source_dir" archive "$source_rev:dist" | tar -xf - -C "$snapshot"
mkdir -p "$repo_dir/dashboard"
rsync -a --delete "$snapshot/" "$repo_dir/dashboard/"
echo "Dashboard copied from Sites commit $source_rev. Review the Git diff before committing."
