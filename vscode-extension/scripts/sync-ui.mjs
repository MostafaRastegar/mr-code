import { cpSync, mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = dirname(root);
const src = join(repo, 'src');
const dest = join(root, 'webview', 'src');

const files = [
  'components/AgentView.tsx',
  'components/AgentView.css',
  'components/AgentCenter.tsx',
  'components/AgentCenter.css',
  'components/AgentMarkdown.tsx',
  'components/AgentMarkdown.css',
  'components/VirtualMessageList.tsx',
  'components/VirtualMessageList.css',
  'components/DiffViewer.css',
  'lib/agent/api.ts',
  'lib/agent/controller.ts',
  'lib/agent/permissions.ts',
  'lib/agent/streaming.ts',
  'lib/agent/text-direction.ts',
  'lib/store.ts',
  'lib/hooks.ts',
  'lib/monaco-instance.ts',
  'lib/languages.ts',
  'stores/agent.ts',
];

for (const file of files) {
  const from = join(src, file);
  if (!existsSync(from)) {
    throw new Error(`Missing UI source file: ${from}`);
  }
  const to = join(dest, file);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}

const fontsSrc = join(repo, 'public', 'fonts');
const fontsDest = join(dest, 'styles', 'fonts');
mkdirSync(fontsDest, { recursive: true });
for (const entry of readdirSync(fontsSrc)) {
  if (!entry.endsWith('.woff2')) continue;
  cpSync(join(fontsSrc, entry), join(fontsDest, entry));
}
const appFonts = readFileSync(join(src, 'app', 'fonts.css'), 'utf8').replace(
  /url\('\/fonts\//g,
  "url('./fonts/"
);
writeFileSync(join(dest, 'styles', 'fonts.css'), appFonts);

console.log(`Synced ${files.length} agent UI files and web fonts from MRCode.`);
