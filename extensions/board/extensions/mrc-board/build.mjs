// Builds the mrc-board VS Code extension:
//   1. compiles src/extension.ts -> dist/extension.js
//   2. bundles the Next.js standalone server (+ static) into server/
//   3. copies the MCP server into mcp/
//
// Usage (after `npm run build` in the repo root):
//   node build.mjs
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ext = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(ext, "../..");

const standalone = path.join(root, ".next", "standalone");
const staticDir = path.join(root, ".next", "static");
if (!existsSync(path.join(standalone, "server.js"))) {
  console.error("Missing .next/standalone — run `npm run build` in the repo root first.");
  process.exit(1);
}

// 1. TypeScript -> dist
console.log("compiling extension…");
execFileSync("npx", ["tsc", "-p", "tsconfig.json"], { cwd: ext, stdio: "inherit" });

// 2. Server bundle
const serverDir = path.join(ext, "server");
rmSync(serverDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });
cpSync(standalone, serverDir, { recursive: true });
cpSync(staticDir, path.join(serverDir, ".next", "static"), { recursive: true });
// never ship a local board database inside the extension
rmSync(path.join(serverDir, ".opencode"), { recursive: true, force: true });
rmSync(path.join(serverDir, "data"), { recursive: true, force: true });

// 3. MCP server
mkdirSync(path.join(ext, "mcp"), { recursive: true });
cpSync(path.join(root, "mcp", "mrc-board-mcp.mjs"), path.join(ext, "mcp", "mrc-board-mcp.mjs"));

const size = (p) => `${(dirSize(p) / 1024 / 1024).toFixed(1)} MB`;
function dirSize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(full) : statSync(full).size;
  }
  return total;
}
console.log(`built: dist/extension.js, server/ (${size(serverDir)}), mcp/mrc-board-mcp.mjs`);
