#!/usr/bin/env bash
# collect.sh — 采集入口。负责把 gh 的 token 注入环境，再交给 collect.mjs。
# 用法: bash collect.sh --out <dir> [--since all] [--proxy http://127.0.0.1:7897]
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "${GH_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
  GH_TOKEN="$(gh auth token 2>/dev/null || true)"
  export GH_TOKEN
fi

exec node "$DIR/collect.mjs" "$@"
