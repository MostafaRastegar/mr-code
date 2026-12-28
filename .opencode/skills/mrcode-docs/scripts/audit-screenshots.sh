#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$root/documentation/docs"
grep -rn "<!-- SCREENSHOT:" --include="*.md" . | grep -v "contributing/screenshots.md" | sort
