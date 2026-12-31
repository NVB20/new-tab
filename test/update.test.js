import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newer, isVersion, stateOf, canUpdate } from '../js/update.js';
import { filesToInstall, gitHash, install } from '../js/updater.js';
import { bump, withVersion } from '../scripts/release.mjs';

const bytes = text => new TextEncoder().encode(text);

test('versions compare number by number', () => {
  assert.ok(newer('1.10.0', '1.9.0'));
  assert.ok(newer('2.0', '1.9.9'));
  assert.ok(!newer('1.1', '1.1.0'));
  assert.ok(!newer('1.0.0', '1.0.1'));
  assert.ok(!newer('', '1.0.0') && !newer(undefined, '1.0.0') && !newer('<b>9</b>', '1.0.0'));
  assert.ok(isVersion('1.0.0') && !isVersion('1.0.0-beta') && !isVersion(2));
});

test('an update is available, ready to reload, or neither', () => {
  const state = (running, disk, latest) => stateOf({ running, disk, latest });
  assert.equal(state('1.0.0', '1.0.0', '1.0.0'), 'current');
  assert.equal(state('1.0.0', '1.0.0', '1.1.0'), 'available');
  assert.equal(state('1.0.0', '1.1.0', '1.1.0'), 'ready');
  assert.equal(state('1.0.0', '1.1.0', ''), 'ready', 'GitHub out of reach');
  assert.equal(state('1.0.0', '1.1.0', '1.2.0'), 'available', 'the folder is behind again');
  assert.equal(state('1.2.0', '1.2.0', '1.1.0'), 'current', 'a version not pushed yet');
  assert.equal(state('1.0.0', undefined, ''), 'current');
});

test('outside the extension there is nothing to update', () => assert.equal(canUpdate, false));

test('only the extension’s own files are installed, the manifest last', () => {
  const blob = (path, mode = '100644') => ({ path, mode, type: 'blob', sha: path });
  const files = filesToInstall([blob('.gitignore'), blob('manifest.json'), blob('js/main.js'), { path: 'js', type: 'tree', sha: 'x' },
    blob('test/a.test.js'), blob('promo/build.mjs'), blob('docs/a.md'), blob('scripts/release.mjs'), blob('link', '120000'), blob('newtab.html')]);
  assert.deepEqual(files.map(f => f.path), ['js/main.js', 'newtab.html', 'manifest.json']);
});

test('gitHash is git’s own', async () => {
  assert.equal(await gitHash(bytes('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
});

// A folder in memory with the parts of the File System Access API the updater uses.
function folder(files, { failOn } = {}) {
  const at = prefix => ({
    getDirectoryHandle: async name => at(`${prefix}${name}/`),
    getFileHandle: async name => ({
      createWritable: async () => {
        if (prefix + name === failOn) { failOn = null; throw new Error('locked'); }
        let next;
        return { write: async b => { next = b; }, close: async () => { files.set(prefix + name, new TextDecoder().decode(next)); } };
      },
    }),
  });
  return at('');
}

test('install writes every file', async () => {
  const files = new Map([['js/a.js', 'old']]);
  await install(folder(files), [{ path: 'js/a.js', before: bytes('old'), bytes: bytes('new') }, { path: 'manifest.json', before: null, bytes: bytes('{}') }]);
  assert.deepEqual([...files], [['js/a.js', 'new'], ['manifest.json', '{}']]);
});

test('a file that can’t be written puts the others back', async () => {
  const files = new Map([['js/a.js', 'old a'], ['js/b.js', 'old b']]);
  const change = (path, was) => ({ path, before: bytes(was), bytes: bytes('new') });
  await assert.rejects(install(folder(files, { failOn: 'js/b.js' }), [change('js/a.js', 'old a'), change('js/b.js', 'old b')]), /locked/);
  assert.deepEqual([...files], [['js/a.js', 'old a'], ['js/b.js', 'old b']]);
});

test('a release raises one number and changes nothing else in the files', () => {
  assert.equal(bump('1.0.9', 'patch'), '1.0.10');
  assert.equal(bump('1.4.2', 'minor'), '1.5.0');
  assert.equal(bump('1.4.2', 'major'), '2.0.0');
  assert.throws(() => bump('1.0.0', 'huge'));
  for (const name of ['manifest.json', 'package.json']) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    const next = withVersion(text, '9.8.7');
    assert.deepEqual(JSON.parse(next), { ...JSON.parse(text), version: '9.8.7' });
    assert.equal(next.length - text.length, '9.8.7'.length - JSON.parse(text).version.length);
  }
});
