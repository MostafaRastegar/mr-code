#!/usr/bin/env python3
import re
from pathlib import Path

root = Path(__file__).resolve().parents[4]
docs = root / "documentation" / "docs"
guide = docs / "contributing" / "screenshots.md"

entries = []
pattern = re.compile(
    r'<!-- SCREENSHOT: ([^\s]+) -->\s*\n!!! screenshot "([^"]+)"\s*\n\s+([^\n]+)'
)
for path in sorted(docs.rglob("*.md")):
    if path == guide:
        continue
    text = path.read_text()
    for match in pattern.finditer(text):
        entries.append(
            (
                str(path.relative_to(docs)),
                match.group(1),
                match.group(2),
                match.group(3).strip(),
            )
        )

rows = "\n".join(
    f"| `{name}` | `{src}` | {title} | {body} |"
    for src, name, title, body in entries
)
content = guide.read_text()
start_marker = "| File under `assets/` | Page | Where to capture | What to show |\n|---|---|---|---|\n"
start = content.find(start_marker)
if start == -1:
    raise SystemExit("screenshot table marker not found")
table_start = start + len(start_marker)
rest = content[table_start:]

for marker in ("\n\n---\n", "\n\n## "):
    idx = rest.find(marker)
    if idx != -1:
        end = idx
        break
else:
    end = len(rest)

content = content[:table_start] + rows + rest[end:]
guide.write_text(content)
print(f"updated {guide} with {len(entries)} screenshots")
