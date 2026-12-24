import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

const wasmTokenizerAvailable = fs.existsSync(
  path.join(process.cwd(), 'public', 'monaco-wasm', 'pkg', 'monaco_wasm.js')
);

const { version: appVersion } = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')
) as { version: string };

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_WASM_TOKENIZER_AVAILABLE: wasmTokenizerAvailable ? 'true' : 'false',
  },
  output: 'export',
  images: {
    unoptimized: true,
  },
  reactStrictMode: false,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  experimental: {
    optimizePackageImports: ['@tabler/icons-react'],
  },
};

export default nextConfig;
