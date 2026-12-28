#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
docs="$root/documentation"
venv="${MRC_DOCS_VENV:-/tmp/opencode/docsvenv}"

if command -v mkdocs >/dev/null 2>&1; then
  mkdocs_bin="$(command -v mkdocs)"
elif [ -x "$venv/bin/mkdocs" ]; then
  mkdocs_bin="$venv/bin/mkdocs"
else
  python3 -m venv "$venv"
  "$venv/bin/pip" install -q -r "$docs/requirements.txt"
  mkdocs_bin="$venv/bin/mkdocs"
fi

cd "$docs"
"$mkdocs_bin" build --strict

echo
echo "Pending screenshots:"
"$root/.opencode/skills/mrcode-docs/scripts/audit-screenshots.sh" || true
