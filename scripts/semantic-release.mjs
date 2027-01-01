#!/usr/bin/env node
// Local semantic release for MRCode and all bundled extensions.
// Conventional commit -> per-package SemVer bump + changelog. No CI required.
//
// Modes:
//   --staged                    Analyze staged changes + commit message file (manual preview)
//   --changes                   Analyze uncommitted working-tree changes
//   --from-commit <rev>         Analyze a single commit (used by post-commit hook)
//   --since <ref>               Analyze all commits since <ref> (e.g. last release tag)
// Options:
//   --dry-run                   Preview without writing files
//   --bump <patch|minor|major>  Force bump level
//   --packages <a,b>            Force target packages (comma separated)
//   --message <text>            Commit message used for --changes / synthetic release
//   --message-file <path>       File containing the commit message
//   --stage                     Stage managed files after updating
//   --commit                    Commit managed files as chore(release)
//   --tag                       Create local git tag(s) after committing
//   --no-tag                    Disable tags

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const RELEASE_RULES = {
  feat: 'minor',
  feature: 'minor',
  fix: 'patch',
  perf: 'patch',
  refactor: 'patch',
  revert: 'patch',
};
const BUMP_ORDER = { patch: 1, minor: 2, major: 3 };
const SECTION_BY_TYPE = {
  feat: 'Added',
  feature: 'Added',
  fix: 'Fixed',
  revert: 'Fixed',
  perf: 'Changed',
  refactor: 'Changed',
  style: 'Changed',
};
const SKIP_DIRS = new Set(['node_modules', 'target', '.git', '.next', 'out', 'dist']);

function toPosix(value) {
  return value.split('\\').join('/');
}

function git(args, { allowFailure = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd();
  } catch (error) {
    if (allowFailure) return null;
    throw error;
  }
}

function walkFiles(dir, predicate, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkFiles(join(dir, entry.name), predicate, acc);
    } else if (predicate(join(dir, entry.name))) {
      acc.push(toPosix(relative(ROOT, join(dir, entry.name))));
    }
  }
  return acc;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(join(ROOT, filePath), 'utf8'));
}

function writeJson(filePath, data) {
  writeFileSync(join(ROOT, filePath), `${JSON.stringify(data, null, 2)}\n`);
}

function readText(filePath) {
  return readFileSync(join(ROOT, filePath), 'utf8');
}

function writeText(filePath, content) {
  writeFileSync(join(ROOT, filePath), content);
}

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(version);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function bumpSemver(version, bump) {
  const parsed = parseSemver(version);
  if (!parsed) throw new Error(`Invalid semver version '${version}'`);
  if (parsed.prerelease && bump === 'patch') {
    return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  }
  if (bump === 'major') return `${parsed.major + 1}.0.0`;
  if (bump === 'minor') return `${parsed.major}.${parsed.minor + 1}.0`;
  if (bump === 'patch') return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  throw new Error(`Unknown bump '${bump}'`);
}

function maxBump(left, right) {
  if (!left) return right;
  if (!right) return left;
  return BUMP_ORDER[right] > BUMP_ORDER[left] ? right : left;
}

function readJsonVersion(filePath) {
  return readJson(filePath).version ?? null;
}

function readPyprojectVersion(filePath) {
  const match = /^version\s*=\s*"([^"]+)"/m.exec(readText(filePath));
  return match ? match[1] : null;
}

function readPackageVersion(pkg) {
  return pkg.kind === 'pyproject'
    ? readPyprojectVersion(pkg.manifest)
    : readJsonVersion(pkg.manifest);
}

function readVersionAtRef(ref, filePath) {
  const content = git(['show', `${ref}:${filePath}`], { allowFailure: true });
  if (content === null) return null;
  try {
    return JSON.parse(content).version ?? null;
  } catch {
    const match = /^version\s*=\s*"([^"]+)"/m.exec(content);
    return match ? match[1] : null;
  }
}

function readIndexVersion(filePath) {
  const content = git(['show', `:${filePath}`], { allowFailure: true });
  if (content === null) return readVersionAtRef('HEAD', filePath);
  try {
    return JSON.parse(content).version ?? null;
  } catch {
    const match = /^version\s*=\s*"([^"]+)"/m.exec(content);
    return match ? match[1] : null;
  }
}

function jsonFilesFor(manifest) {
  const files = [manifest];
  const lock = manifest.replace(/package\.json$/, 'package-lock.json');
  if (lock !== manifest && existsSync(join(ROOT, lock))) files.push(lock);
  return files;
}

const EXTENSION_SCAN_SKIP = new Set([
  ...SKIP_DIRS,
  'server',
  'build',
  'coverage',
  '.turbo',
  '.vscode-test',
]);

function collectPackageManifests(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXTENSION_SCAN_SKIP.has(entry.name)) continue;
      collectPackageManifests(join(dir, entry.name), acc);
    } else if (entry.name === 'package.json') {
      acc.push(toPosix(relative(ROOT, join(dir, entry.name))));
    }
  }
  return acc;
}

function buildPackages() {
  const packages = [
    {
      id: 'mrcode',
      name: 'MRCode',
      kind: 'app',
      manifest: 'package.json',
      changelog: 'CHANGELOG.md',
      aliases: ['app', 'desktop', 'tauri', 'web', 'frontend', 'ui'],
      prefixes: ['src/', 'src-tauri/', 'public/', 'resources/', 'scripts/'],
      files: [
        'package.json',
        'package-lock.json',
        'Cargo.toml',
        'next.config.ts',
        'tsconfig.json',
        'vitest.config.ts',
      ],
    },
    {
      id: 'extension-host',
      name: 'mrcode-extension-host',
      kind: 'npm',
      manifest: 'extension-host/package.json',
      changelog: 'extension-host/CHANGELOG.md',
      aliases: ['host'],
      prefixes: ['extension-host/'],
      files: [],
    },
    {
      id: 'monaco-wasm',
      name: '@mrcode/monaco-wasm',
      kind: 'npm',
      manifest: 'monaco-wasm/package.json',
      changelog: 'monaco-wasm/CHANGELOG.md',
      aliases: ['wasm', 'monaco'],
      prefixes: ['monaco-wasm/'],
      files: [],
      cargoPackageFile: 'monaco-wasm/Cargo.toml',
    },
    {
      id: 'mrcode-app-npm',
      name: 'mrcode-app (npm wrapper)',
      kind: 'npm',
      manifest: 'packages/npm/package.json',
      changelog: 'packages/npm/CHANGELOG.md',
      aliases: ['npm'],
      prefixes: ['packages/npm/'],
      files: [],
    },
    {
      id: 'mrcode-app-pypi',
      name: 'mrcode-app (pypi wrapper)',
      kind: 'pyproject',
      manifest: 'packages/pypi/pyproject.toml',
      changelog: 'packages/pypi/CHANGELOG.md',
      aliases: ['pypi', 'python-package'],
      prefixes: ['packages/pypi/', 'crates/mrcode-core/python/'],
      files: [],
      pyprojects: [
        'packages/pypi/pyproject.toml',
        'crates/mrcode-core/python/pyproject.toml',
      ],
    },
  ];

  const extensionsDir = join(ROOT, 'extensions');
  if (existsSync(extensionsDir)) {
    const registered = new Set();
    const addExtensionPackage = (manifest, directId) => {
      if (registered.has(manifest)) return;
      const segments = manifest.split('/');
      const isNested = segments.length > 3;
      const data = readJson(manifest);
      if (isNested && !data.engines?.vscode) return;
      const dir = manifest.slice(0, -'/package.json'.length);
      const dirName = segments[segments.length - 2];
      let id = isNested ? data.name || dirName : directId;
      if (packages.some((pkg) => pkg.id === id)) {
        id = dir.replace(/^extensions\//, '').replace(/\//g, '-');
      }
      packages.push({
        id,
        name: data.name || id,
        kind: 'npm',
        manifest,
        changelog: `${dir}/CHANGELOG.md`,
        aliases: id === 'mrc-agent' ? ['agent'] : [],
        prefixes: [`${dir}/`],
        files: [],
      });
      registered.add(manifest);
    };

    for (const entry of readdirSync(extensionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const rootManifest = `extensions/${entry.name}/package.json`;
      if (existsSync(join(ROOT, rootManifest))) {
        addExtensionPackage(rootManifest, entry.name);
      }
      for (const manifest of collectPackageManifests(join(extensionsDir, entry.name))) {
        if (manifest !== rootManifest) addExtensionPackage(manifest);
      }
    }
  }

  // Sort so longer prefixes are checked first (crates/mrcode-core/python before crates/).
  packages.sort((a, b) => {
    const aLen = Math.max(...a.prefixes.map((p) => p.length), 0);
    const bLen = Math.max(...b.prefixes.map((p) => p.length), 0);
    return bLen - aLen;
  });
  return packages;
}

const PACKAGES = buildPackages();

function findPackageById(id) {
  return PACKAGES.find((pkg) => pkg.id === id || pkg.name === id);
}

function detectPackagesFromFiles(files) {
  const matched = new Set();
  for (const rawFile of files) {
    const file = toPosix(rawFile).replace(/^\.\//, '');
    if (!file) continue;
    let found = false;
    for (const pkg of PACKAGES) {
      if (pkg.files.includes(file)) {
        matched.add(pkg);
        found = true;
        break;
      }
      if (pkg.prefixes.some((prefix) => file === prefix.slice(0, -1) || file.startsWith(prefix))) {
        matched.add(pkg);
        found = true;
        break;
      }
    }
    if (found) continue;
  }
  return Array.from(matched);
}

function packagesForCommit(files, commit) {
  const scope = commit.scope?.toLowerCase();
  if (scope) {
    const candidates = scope.split(/[,\/]/).map((part) => part.trim()).filter(Boolean);
    const matched = new Set();
    for (const candidate of candidates) {
      let hits = PACKAGES.filter((pkg) => pkg.id.toLowerCase() === candidate);
      if (hits.length === 0) {
        hits = PACKAGES.filter(
          (pkg) => pkg.name.toLowerCase() === candidate || pkg.aliases.includes(candidate)
        );
      }
      for (const pkg of hits) matched.add(pkg);
    }
    if (matched.size > 0) return Array.from(matched);
  }
  return detectPackagesFromFiles(commit.files ?? files);
}

function parseCommitMessage(rawMessage) {
  const normalized = rawMessage.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const subject = (lines[0] ?? '').trim();
  const body = lines.slice(1).join('\n').trim();
  const match = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/.exec(subject);
  if (!match) {
    return {
      conventional: false,
      type: null,
      scope: null,
      breaking: false,
      subject,
      description: subject,
      body,
    };
  }
  const breaking = Boolean(match[3]) || /(^|\n)BREAKING[ -]CHANGE:/.test(body);
  return {
    conventional: true,
    type: match[1].toLowerCase(),
    scope: match[2]?.trim() ?? null,
    breaking,
    subject,
    description: match[4].trim(),
    body,
  };
}

function bumpForCommit(commit) {
  if (!commit.conventional) return null;
  if (commit.breaking) return 'major';
  return RELEASE_RULES[commit.type] ?? null;
}

function bodyBullets(body) {
  if (!body) return [];
  return body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  const options = {
    mode: null,
    rev: null,
    since: null,
    dryRun: false,
    bump: null,
    setVersion: null,
    packages: null,
    message: null,
    messageFile: null,
    stage: false,
    commit: false,
    tag: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--staged':
        options.mode = 'staged';
        break;
      case '--changes':
        options.mode = 'changes';
        break;
      case '--from-commit':
        options.mode = 'commit';
        options.rev = argv[++index];
        break;
      case '--since':
        options.mode = 'since';
        options.since = argv[++index];
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--bump':
        options.bump = argv[++index];
        break;
      case '--set-version':
        options.setVersion = argv[++index];
        break;
      case '--packages':
        options.packages = argv[++index]
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        break;
      case '--message':
        options.message = argv[++index];
        break;
      case '--message-file':
        options.messageFile = argv[++index];
        break;
      case '--stage':
        options.stage = true;
        break;
      case '--commit':
        options.commit = true;
        break;
      case '--tag':
        options.tag = true;
        break;
      case '--no-tag':
        options.tag = false;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (options.bump && !BUMP_ORDER[options.bump]) {
    throw new Error(`Invalid --bump value '${options.bump}'. Use patch, minor or major.`);
  }
  if (options.setVersion && !parseSemver(options.setVersion)) {
    throw new Error(`Invalid --set-version value '${options.setVersion}'. Use semver.`);
  }
  if (!options.mode) options.mode = options.packages || options.bump || options.setVersion ? 'changes' : 'since';
  if (options.mode === 'since' && !options.since) {
    const lastTag = git(['describe', '--tags', '--abbrev=0'], { allowFailure: true });
    options.since = lastTag || 'HEAD~1';
  }
  return options;
}

function printHelp() {
  console.log(`Usage: node scripts/semantic-release.mjs [mode] [options]

Modes:
  --staged                      Analyze staged changes + commit message file (manual)
  --changes                     Analyze uncommitted working-tree changes
  --from-commit <rev>           Analyze one commit (post-commit hook)
  --since <ref>                 Analyze all commits since <ref> (default: last tag)

Options:
  --dry-run                     Print what would change without writing
  --bump <patch|minor|major>    Force bump level
  --set-version <semver>        Set an explicit target version (e.g. align to 1.0.0)
  --packages <a,b>              Force target packages
  --message <text>              Commit message (for --changes/synthetic)
  --message-file <path>         Read commit message from file
  --stage                       Stage managed files
  --commit                      Create chore(release) commit
  --tag                         Create local tags (for --commit)
`);
}

function getStagedFiles() {
  const output = git(['diff', '--cached', '--name-only', '--diff-filter=ACMRD']);
  return output ? output.split(/\r?\n/).filter(Boolean) : [];
}

function getChangedFiles() {
  const output = git(['status', '--porcelain', '-uall']);
  if (!output) return [];
  const files = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let file = line.slice(3).trim();
    const renameIndex = file.indexOf(' -> ');
    if (renameIndex >= 0) file = file.slice(renameIndex + 4).trim();
    if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1);
    files.push(file);
  }
  return files;
}

function commitFiles(rev) {
  const output = git(['show', '--pretty=format:', '--name-only', rev]);
  return output ? output.split(/\r?\n/).filter(Boolean) : [];
}

function collectCommitEntries(options) {
  if (options.mode === 'staged' || options.mode === 'changes') {
    let messageText = options.message;
    if (!messageText && options.messageFile) {
      messageText = readFileSync(options.messageFile, 'utf8');
    }
    if (!messageText) messageText = '';
    const commit = parseCommitMessage(messageText);
    if (options.bump) {
      const inferredType = options.bump === 'minor' ? 'feat' : options.bump === 'major' ? 'feat' : 'fix';
      if (!commit.conventional) {
        commit.type = inferredType;
        commit.description = messageText.trim().split('\n')[0] || `${options.bump} release`;
        commit.conventional = true;
      }
      commit.breaking = options.bump === 'major';
    }
    return {
      commits: [commit],
      files: options.mode === 'staged' ? getStagedFiles() : getChangedFiles(),
    };
  }
  if (options.mode === 'commit') {
    const rev = options.rev || 'HEAD';
    const message = git(['log', '-1', '--format=%B', rev]);
    return { commits: [parseCommitMessage(message)], files: commitFiles(rev), rev };
  }
  // since
  const commits = [];
  const files = new Set();
  const revs = git(['rev-list', '--reverse', `${options.since}..HEAD`], { allowFailure: true });
  for (const rev of revs ? revs.split(/\r?\n/).filter(Boolean) : []) {
    const message = git(['log', '-1', '--format=%B', rev]);
    const revFiles = commitFiles(rev);
    commits.push({ ...parseCommitMessage(message), rev, files: revFiles });
    for (const file of revFiles) files.add(file);
  }
  return { commits, files: Array.from(files) };
}

function packageFiles(pkg) {
  if (pkg.kind === 'app') {
    return ['Cargo.toml', 'src-tauri/Cargo.toml', 'Cargo.lock'];
  }
  if (pkg.kind === 'pyproject') return pkg.pyprojects ?? [pkg.manifest];
  return jsonFilesFor(pkg.manifest);
}

function updateJsonVersions(filePath, newVersion) {
  const changedFiles = [];
  if (!existsSync(join(ROOT, filePath))) return changedFiles;
  const data = readJson(filePath);
  let changed = false;
  if (data.version !== newVersion) {
    data.version = newVersion;
    changed = true;
  }
  if (filePath.endsWith('package-lock.json') && data.packages && data.packages['']) {
    if (data.packages[''].version !== newVersion) {
      data.packages[''].version = newVersion;
      changed = true;
    }
  }
  if (changed) {
    writeJson(filePath, data);
    changedFiles.push(filePath);
  }
  return changedFiles;
}

function updatePyprojectVersions(files, newVersion) {
  const changedFiles = [];
  for (const filePath of files) {
    if (!existsSync(join(ROOT, filePath))) continue;
    const content = readText(filePath);
    const next = content.replace(/^version\s*=\s*"[^"]+"/m, `version = "${newVersion}"`);
    if (next !== content) {
      writeText(filePath, next);
      changedFiles.push(filePath);
    }
  }
  return changedFiles;
}

function setTomlSectionValue(content, sectionName, key, newValue) {
  const lines = content.split('\n');
  let inSection = false;
  let changed = false;
  const pattern = new RegExp(`^(\\s*${key}\\s*=\\s*)"[^"]*"`);
  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (/^\[.*\]$/.test(trimmed)) {
      inSection = trimmed === `[${sectionName}]`;
      return line;
    }
    if (!inSection || !pattern.test(line)) return line;
    changed = true;
    return line.replace(pattern, `$1"${newValue}"`);
  });
  return { content: nextLines.join('\n'), changed };
}

function updateCargoPackageVersion(filePath, newVersion) {
  if (!existsSync(join(ROOT, filePath))) return [];
  const content = readText(filePath);
  const updated = setTomlSectionValue(content, 'package', 'version', newVersion);
  if (!updated.changed) return [];
  writeText(filePath, updated.content);
  return [filePath];
}

function replacePathDependencyVersions(content, newVersion) {
  return content.replace(/^.*\bpath\s*=\s*"[^"]*".*$/gm, (line) => {
    if (!/\bversion\s*=\s*"/.test(line)) return line;
    return line.replace(/\bversion\s*=\s*"[^"]+"/, `version = "${newVersion}"`);
  });
}

function updateCargoLockVersion(filePath, newVersion, names) {
  if (!existsSync(join(ROOT, filePath))) return false;
  const absolute = join(ROOT, filePath);
  const lock = readFileSync(absolute, 'utf8');
  const blocks = lock.split(/(?=\[\[package\]\])/);
  let changed = false;
  const nextBlocks = blocks.map((block) => {
    const name = /^name = "([^"]+)"/m.exec(block)?.[1];
    if (!name || !names.has(name)) return block;
    if (/^source = /m.test(block)) return block;
    const next = block.replace(/^version = "[^"]+"/m, `version = "${newVersion}"`);
    if (next !== block) changed = true;
    return next;
  });
  if (changed) writeFileSync(absolute, nextBlocks.join(''));
  return changed;
}

function updateAppCargo(newVersion) {
  const changed = new Set();
  const cargoFiles = walkFiles(ROOT, (file) => toPosix(relative(ROOT, file)).endsWith('Cargo.toml'));
  const workspaceMembers = new Set();
  let workspaceMembersListed = false;

  for (const filePath of cargoFiles) {
    const content = readFileSync(join(ROOT, filePath), 'utf8');
    const pkgName = /\[package\][\s\S]*?\bname\s*=\s*"([^"]+)"/.exec(content)?.[1];
    const usesWorkspaceVersion = /\[package\][\s\S]*?\bversion\.workspace\s*=\s*true/.test(content);
    if (pkgName && filePath !== 'monaco-wasm/Cargo.toml') {
      if (
        usesWorkspaceVersion ||
        filePath === 'src-tauri/Cargo.toml' ||
        filePath.startsWith('crates/')
      ) {
        workspaceMembers.add(pkgName);
      }
    }
    if (filePath === 'Cargo.toml') {
      const match = /\[workspace\.package\][\s\S]*?\bversion\s*=\s*"([^"]+)"/.exec(content);
      if (!match) console.warn('[semantic-release] Could not read workspace Cargo version.');
      workspaceMembersListed = true;
    }
  }
  if (!workspaceMembersListed) {
    console.warn('[semantic-release] Root Cargo.toml not found.');
  }

  for (const filePath of cargoFiles) {
    if (filePath === 'monaco-wasm/Cargo.toml') continue;
    const absolute = join(ROOT, filePath);
    let content = readFileSync(absolute, 'utf8');
    const original = content;

    if (filePath === 'Cargo.toml') {
      content = setTomlSectionValue(content, 'workspace.package', 'version', newVersion).content;
    } else if (filePath !== 'monaco-wasm/Cargo.toml') {
      content = setTomlSectionValue(content, 'package', 'version', newVersion).content;
    }

    content = replacePathDependencyVersions(content, newVersion);

    if (content !== original) {
      writeFileSync(absolute, content);
      changed.add(filePath);
    }
  }

  if (updateCargoLockVersion('Cargo.lock', newVersion, workspaceMembers)) {
    changed.add('Cargo.lock');
  }

  return Array.from(changed);
}

function updatePackageVersions(pkg, newVersion) {
  const changed = new Set();
  if (pkg.kind === 'app') {
    for (const file of ['package.json', 'package-lock.json']) {
      for (const updated of updateJsonVersions(file, newVersion)) changed.add(updated);
    }
    if (existsSync(join(ROOT, 'src-tauri/tauri.conf.json'))) {
      const conf = readJson('src-tauri/tauri.conf.json');
      if (conf.version !== newVersion) {
        conf.version = newVersion;
        writeJson('src-tauri/tauri.conf.json', conf);
        changed.add('src-tauri/tauri.conf.json');
      }
    }
    for (const updated of updateAppCargo(newVersion)) changed.add(updated);
    return Array.from(changed);
  }

  if (pkg.kind === 'pyproject') {
    for (const updated of updatePyprojectVersions(pkg.pyprojects ?? [pkg.manifest], newVersion)) {
      changed.add(updated);
    }
    return Array.from(changed);
  }

  for (const file of jsonFilesFor(pkg.manifest)) {
    for (const updated of updateJsonVersions(file, newVersion)) changed.add(updated);
  }
  if (pkg.cargoPackageFile) {
    for (const updated of updateCargoPackageVersion(pkg.cargoPackageFile, newVersion)) {
      changed.add(updated);
    }
    const cargoName = /\[package\][\s\S]*?\bname\s*=\s*"([^"]+)"/.exec(
      existsSync(join(ROOT, pkg.cargoPackageFile)) ? readText(pkg.cargoPackageFile) : ''
    )?.[1];
    if (cargoName && updateCargoLockVersion('Cargo.lock', newVersion, new Set([cargoName]))) {
      changed.add('Cargo.lock');
    }
  }
  return Array.from(changed);
}

function changelogSectionBlocks(commits) {
  const sections = new Map();
  const add = (section, entry) => {
    if (!sections.has(section)) sections.set(section, []);
    if (!sections.get(section).includes(entry)) sections.get(section).push(entry);
  };
  for (const commit of commits) {
    if (!commit.description) continue;
    if (commit.breaking) {
      add('Changed', `**BREAKING:** ${commit.description}`);
    }
    const section = SECTION_BY_TYPE[commit.type] ?? (commit.breaking ? 'Changed' : null);
    if (section) add(section, commit.description);
    for (const bullet of bodyBullets(commit.body)) {
      add(section ?? 'Changed', bullet);
    }
  }
  const order = ['Added', 'Changed', 'Fixed', 'Removed'];
  const sectionsText = order
    .filter((section) => sections.has(section))
    .map((section) => {
      const bullets = sections.get(section).map((entry) => `- ${entry}`).join('\n');
      return `### ${section}\n\n${bullets}`;
    });
  return sectionsText.join('\n\n');
}

function updateChangelog(pkg, newVersion, commits) {
  const sections = changelogSectionBlocks(commits);
  if (!sections) return [];
  const today = new Date().toISOString().slice(0, 10);
  const entry = `## [${newVersion}] - ${today}\n\n${sections}\n`;
  const changelogPath = pkg.changelog;
  const absolute = join(ROOT, changelogPath);
  if (!existsSync(absolute)) {
    const content = `# Changelog\n\nAll notable changes to ${pkg.name} will be documented in this file.\n\n${entry}`;
    writeText(changelogPath, content);
    return [changelogPath];
  }
  const content = readFileSync(absolute, 'utf8');
  if (content.includes(`## [${newVersion}]`)) return [];
  const match = /^## \[(?!Unreleased\])/m.exec(content);
  let next;
  if (match) {
    const index = match.index;
    const before = content.slice(0, index).replace(/\s*$/, '');
    const after = content.slice(index);
    next = `${before}\n\n${entry}\n${after}`;
  } else {
    next = `${content.replace(/\s*$/, '')}\n\n${entry}`;
  }
  writeText(changelogPath, next);
  return [changelogPath];
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { commits, files } = collectCommitEntries(options);

  if (commits.length === 0) {
    console.log('[semantic-release] No commits to analyze.');
    return;
  }

  const relevantCommits = commits.filter((commit) => {
    if (!options.setVersion && commit.subject && /^chore\(release\):/i.test(commit.subject)) {
      return false;
    }
    if (commit.subject && /^Merge /i.test(commit.subject)) return false;
    return true;
  });
  if (relevantCommits.length === 0) {
    console.log('[semantic-release] No release-worthy commits.');
    return;
  }

  let targetPackages = [];
  if (options.packages) {
    targetPackages = options.packages.map((id) => {
      const pkg = findPackageById(id);
      if (!pkg) {
        throw new Error(
          `Unknown package '${id}'. Known: ${PACKAGES.map((item) => item.id).join(', ')}`
        );
      }
      return pkg;
    });
  } else {
    const matched = new Map();
    for (const commit of relevantCommits) {
      const bump = options.bump ?? bumpForCommit(commit);
      if (!bump) continue;
      for (const pkg of packagesForCommit(files, commit)) {
        matched.set(pkg.id, pkg);
      }
    }
    targetPackages = Array.from(matched.values());
  }

  if (targetPackages.length === 0) {
    console.log('[semantic-release] No affected packages for these commit types.');
    return;
  }

  const plan = [];
  for (const pkg of targetPackages) {
    const commitBumps = [];
    for (const commit of relevantCommits) {
      const bump = options.bump ?? bumpForCommit(commit);
      if (!bump) continue;
      const pkgMatches = packagesForCommit(files, commit).some((match) => match.id === pkg.id);
      if (!pkgMatches) continue;
      commitBumps.push(bump);
    }
    const bump = commitBumps.reduce((acc, next) => maxBump(acc, next), null);
    if (!bump && !options.setVersion) continue;

    const currentVersion = readPackageVersion(pkg);
    if (!currentVersion) {
      console.warn(`[semantic-release] Skipping ${pkg.id}: could not read version.`);
      continue;
    }

    if (
      options.mode === 'staged' &&
      !options.packages &&
      !options.bump &&
      readIndexVersion(pkg.manifest) !== readVersionAtRef('HEAD', pkg.manifest)
    ) {
      console.log(`[semantic-release] ${pkg.id} is already bumped; skipping.`);
      continue;
    }

    if (options.mode === 'commit' && !options.packages && !options.bump) {
      const rev = options.rev || 'HEAD';
      const parentVersion = readVersionAtRef(`${rev}~1`, pkg.manifest);
      const headVersion = readVersionAtRef(rev, pkg.manifest);
      if (parentVersion !== null && headVersion !== null && parentVersion !== headVersion) {
        console.log(`[semantic-release] ${pkg.id} is already bumped in ${rev}; skipping.`);
        continue;
      }
    }

    const nextVersion = options.setVersion ?? bumpSemver(currentVersion, bump);
    const packageCommits = relevantCommits.filter((commit) =>
      packagesForCommit(files, commit).some((match) => match.id === pkg.id)
    );
    plan.push({
      pkg,
      bump: options.setVersion ? `set ${options.setVersion}` : bump,
      currentVersion,
      nextVersion,
      commits: packageCommits,
    });
  }

  if (plan.length === 0) {
    console.log('[semantic-release] Nothing to release.');
    return;
  }

  const stageFiles = new Set();
  for (const item of plan) {
    console.log(
      `[semantic-release] ${item.pkg.id}: ${item.currentVersion} -> ${item.nextVersion} (${item.bump})`
    );
    if (options.dryRun) {
      console.log(`  files: ${packageFiles(item.pkg).join(', ')}`);
      console.log(`  changelog: ${item.pkg.changelog}`);
      continue;
    }
    const updated = updatePackageVersions(item.pkg, item.nextVersion);
    for (const file of updated) stageFiles.add(file);
    const changelogFiles = updateChangelog(item.pkg, item.nextVersion, item.commits);
    for (const file of changelogFiles) stageFiles.add(file);
    for (const file of updated) console.log(`  updated ${file}`);
    for (const file of changelogFiles) console.log(`  updated ${file}`);
  }

  if (options.dryRun) {
    console.log('[semantic-release] Dry run complete.');
    return;
  }

  if (options.stage) {
    const list = Array.from(stageFiles).filter(Boolean);
    if (list.length > 0) git(['add', '--', ...list]);
  }

  if (options.commit && stageFiles.size > 0) {
    const list = Array.from(stageFiles).filter(Boolean);
    const summary = plan.map((item) => `${item.pkg.id}@${item.nextVersion}`).join(', ');
    git(['add', '--', ...list]);
    git(['commit', '--only', '-m', `chore(release): ${summary}`, '--', ...list]);
    if (options.tag) {
      for (const item of plan) {
        const tagName =
          item.pkg.kind === 'app' ? `v${item.nextVersion}` : `${item.pkg.id}-v${item.nextVersion}`;
        const exists = git(['rev-parse', '-q', '--verify', `refs/tags/${tagName}`], {
          allowFailure: true,
        });
        if (exists !== null) {
          console.log(`[semantic-release] Tag ${tagName} already exists; skipping.`);
          continue;
        }
        git(['tag', '-a', tagName, '-m', `Release ${item.pkg.id} ${item.nextVersion}`]);
        console.log(`[semantic-release] Tagged ${tagName}`);
      }
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`[semantic-release] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
