#!/usr/bin/env bash
# From the eval checkout root. Keep the two source exports, tarballs and fresh installations.
set -euo pipefail
umask 077
root=${1:?private output directory}
mkdir -p "$root"
root=$(realpath "$root")
git init -q --bare "$root/upstream.git"
pin=000650b156983f5159695b441477f4e63b25dc85
git -C "$root/upstream.git" fetch -q --depth=1 https://github.com/petergyang/no-ai-slop "$pin"
git -C "$root/upstream.git" update-ref refs/heads/pinned "$pin"
git -C "$root/upstream.git" show "$pin:skills/no-ai-slop/SKILL.md" > "$root/SKILL.md"
echo "992b365f51a2f62cf4c1c5ed22049a9ee551dfea677550c1a72b371c0ceadd62  $root/SKILL.md" | sha256sum --check
for side in base candidate; do
  ref=7122f005cfbb8660b632200410578b31204bde72
  if [[ $side == candidate ]]; then ref=d138d702ab149c613aa60bd41f9fa0c9e31bebd6; fi
  dir="$root/$side"
  mkdir "$dir"
  mkdir "$dir/source"
  git archive "$ref" | tar -x -C "$dir/source"
  (cd "$dir/source"; npm ci --prefer-offline --no-audit --no-fund; npm pack --pack-destination "$dir")
  npm install --prefix "$dir/install" --ignore-scripts --prefer-offline --no-audit --no-fund "$dir/code-crawler-0.1.0.tgz"
  sha256sum "$dir/code-crawler-0.1.0.tgz"
done
