import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the board clean while developing (errors still show up).
  devIndicators: false,
  // Self-contained server bundle, ready to be wrapped by a VS Code extension webview.
  output: "standalone",
  // Never ship local data or design files inside the standalone bundle.
  outputFileTracingExcludes: {
    "/*": ["./data/**", "./design/**"],
    "next-server": ["./data/**", "./design/**"],
  },
};

export default nextConfig;
