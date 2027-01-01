// Builds the mrc-board VS Code extension:
//   1. bundles src/extension.ts -> dist/extension.js
//   2. bundles the Next.js standalone server (+ static) into server/
//   3. copies the MCP server into mcp/
//
// Usage (after building the board app in extensions/board):
//   node build.mjs
import { build, context } from "esbuild";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ext = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(ext, "../..");
const watch = process.argv.includes("--watch");

const standalone = path.join(root, ".next", "standalone");
const staticDir = path.join(root, ".next", "static");
if (!existsSync(path.join(standalone, "server.js"))) {
  console.error("Missing .next/standalone — run `npm run build` in extensions/board first.");
  process.exit(1);
}

const extensionOptions = {
  entryPoints: [path.join(ext, "src", "extension.ts")],
  outfile: path.join(ext, "dist", "extension.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode"],
  sourcemap: false,
  logLevel: "info",
};

if (watch) {
  const ctx = await context(extensionOptions);
  await ctx.watch();
  console.log("Watching extension...");
} else {
  console.log("compiling extension…");
  await build(extensionOptions);
}

const serverDir = path.join(ext, "server");
rmSync(serverDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });
cpSync(standalone, serverDir, { recursive: true });
cpSync(staticDir, path.join(serverDir, ".next", "static"), { recursive: true });
rmSync(path.join(serverDir, ".opencode"), { recursive: true, force: true });
rmSync(path.join(serverDir, "data"), { recursive: true, force: true });

for (const rel of [
  "node_modules/sharp",
  "node_modules/@img",
  "node_modules/next/dist/server/capsize-font-metrics.json",
]) {
  rmSync(path.join(serverDir, rel), { recursive: true, force: true });
}

function pruneBuildNoise(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      pruneBuildNoise(full);
      continue;
    }
    if (
      entry.name.endsWith(".nft.json") ||
      entry.name.endsWith(".map") ||
      entry.name.endsWith(".d.ts") ||
      entry.name.endsWith(".d.mts") ||
      entry.name.endsWith(".d.cts")
    ) {
      rmSync(full, { force: true });
    }
  }
}
pruneBuildNoise(serverDir);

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
