import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Keep the board clean while developing (errors still show up).
  devIndicators: false,
  // Self-contained server bundle, ready to be wrapped by a VS Code extension webview.
  output: "standalone",
  images: { unoptimized: true },
  // Anchor the trace at this app so .next/standalone/server.js sits at the top
  // of the bundle even when this folder lives inside a monorepo.
  outputFileTracingRoot: rootDir,
  // Never ship local data or design files inside the standalone bundle.
  outputFileTracingExcludes: {
    "/*": ["./data/**", "./design/**"],
    "next-server": ["./data/**", "./design/**"],
  },
};

export default nextConfig;
