import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = packageJson.version;
const appDir = join(root, 'release', 'win-unpacked');
const resourcesDir = join(appDir, 'resources');
const unpackedDir = join(resourcesDir, 'app.asar.unpacked');
const installer = join(root, 'release', `AWA-${version}-x64.exe`);

const errors = [];
const checked = [];

function requirePath(path, label) {
  if (existsSync(path)) {
    checked.push(label);
    return true;
  }
  errors.push(`missing: ${label} (${relative(root, path)})`);
  return false;
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

requirePath(join(root, 'out', 'renderer', 'bar.html'), 'bar renderer');
requirePath(join(root, 'out', 'renderer', 'settings.html'), 'settings renderer');
requirePath(join(appDir, 'AWA.exe'), 'packaged executable');
requirePath(join(resourcesDir, 'app.asar'), 'app.asar');
requirePath(join(resourcesDir, 'app.ico'), 'app.ico resource');
requirePath(join(resourcesDir, 'tray.ico'), 'tray.ico resource');
requirePath(join(resourcesDir, 'tray.png'), 'tray.png resource');
requirePath(installer, 'NSIS installer');

if (
  existsSync(join(resourcesDir, 'app.asar')) &&
  statSync(join(resourcesDir, 'app.asar')).size === 0
) {
  errors.push('app.asar is empty');
}

if (existsSync(installer) && statSync(installer).size === 0) {
  errors.push('NSIS installer is empty');
}

if (existsSync(unpackedDir)) {
  const nativeFiles = walk(unpackedDir).filter((path) => path.toLowerCase().endsWith('.node'));
  if (nativeFiles.length === 0) {
    errors.push('no unpacked .node files found');
  } else {
    checked.push(`${nativeFiles.length} unpacked native file(s)`);
    console.log(
      'unpacked native files:',
      nativeFiles.map((path) => relative(root, path)).join(', '),
    );
  }

  const keyringNative = nativeFiles.find((path) => /keyring/i.test(path));
  if (!keyringNative) {
    errors.push('keyring native binding not found in app.asar.unpacked');
  }
} else {
  errors.push('app.asar.unpacked is missing');
}

if (errors.length > 0) {
  console.error('verify:package FAILED');
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`verify:package OK (${checked.length} checks)`);
}
