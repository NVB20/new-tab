// npm run release [patch|minor|major]: raises the version in manifest.json and package.json and
// commits it. Pushing that commit is what tells people there's an update (js/update.js), so it is
// left to you.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = ['manifest.json', 'package.json'];

export function bump(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Use patch, minor or major, not “${kind}”.`);
}

// The file's text with its version changed and nothing else.
export function withVersion(text, version) {
  return text.replace(/^(\s*"version":\s*")[^"]+(")/m, `$1${version}$2`);
}

function release(kind = 'patch') {
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  const read = path => readFileSync(`${ROOT}/${path}`, 'utf8');
  const from = JSON.parse(read('manifest.json')).version;
  const to = bump(from, kind);

  if (git('branch', '--show-current') !== 'main') throw new Error('Switch to main first: updates come from main.');
  if (git('status', '--porcelain')) throw new Error('Commit or stash your changes first.');
  git('fetch', '--quiet', 'origin', 'main');
  if (Number(git('rev-list', '--count', 'main..origin/main'))) throw new Error('GitHub’s main has commits you don’t have: git pull first.');

  const last = git('log', '-1', '--format=%H', '-G"version":', '--', 'manifest.json');
  const commits = git('log', '--no-merges', '--format=  %s', `${last}..HEAD`);
  if (!commits) throw new Error(`Nothing new since ${from}.`);
  console.log(`Since ${from}:\n${commits}\n`);

  const tests = spawnSync(process.execPath, ['--test'], { cwd: ROOT, encoding: 'utf8' });
  if (tests.status !== 0) throw new Error(`The tests fail, so nothing was released:\n${tests.stdout.slice(-3000)}`);

  for (const path of FILES) writeFileSync(`${ROOT}/${path}`, withVersion(read(path), to));
  git('commit', '--quiet', '-m', `release: ${to}`, '--', ...FILES);
  console.log(`${from} → ${to}, committed. To tell everyone: git push origin main`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    release(process.argv[2]);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
