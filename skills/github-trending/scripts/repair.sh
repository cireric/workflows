#!/usr/bin/env bash
# repair.sh — 回补元数据空洞。与 collect.sh 一样负责注入 gh token。
# 用法: bash repair.sh --data <dir> [--dry-run]
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "${GH_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
  GH_TOKEN="$(gh auth token 2>/dev/null || true)"
  export GH_TOKEN
fi

exec node "$DIR/repair.mjs" "$@"
