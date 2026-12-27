/** Checks that hold the extension together: files exist, imports resolve, permissions stay minimal. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MESSAGES } from '../utils/constants.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const folders = ['background', 'components', 'content', 'dashboard', 'history', 'popup', 'profile', 'scripts', 'settings', 'utils'];
const files = folders.flatMap((folder) => readdirSync(join(root, folder)).map((name) => `${folder}/${name}`));

test('manifest points at real files', () => {
  const paths = [
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
    manifest.action.default_popup, manifest.options_page, manifest.background.service_worker,
  ];
  for (const path of paths) assert.ok(existsSync(join(root, path)), path);
});

test('asks for no site access at install', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});

test('imports, links and injected files all resolve', () => {
  for (const file of files) {
    const source = read(file);
    const pattern = file.endsWith('.html') ? /(?:src|href)="([^"#?]+)/g : /from '(\.[^']+)'/g;
    for (const [, target] of source.matchAll(pattern)) {
      if (target.startsWith('https://')) continue;
      assert.ok(existsSync(resolve(root, dirname(file), target)), `${file} → ${target}`);
    }
  }
  const [, list] = /CONTENT_FILES = \[([^\]]+)\]/.exec(read('background/serviceWorker.js'));
  for (const [, path] of list.matchAll(/'([^']+)'/g)) assert.ok(existsSync(join(root, path)), path);
});

test('content script message names match the shared constants', () => {
  const names = [...read('content/content.js').matchAll(/const \w+ = '(atm:[^']+)'/g)].map((match) => match[1]);
  assert.ok(names.length > 0);
  for (const name of names) assert.ok(Object.values(MESSAGES).includes(name), name);
});

test('only the AI file can contact a server, and nothing builds HTML from text', () => {
  for (const file of files.filter((name) => name.endsWith('.js'))) {
    const source = read(file);
    assert.doesNotMatch(source, /XMLHttpRequest|WebSocket|sendBeacon|innerHTML|insertAdjacentHTML|\beval\(/, file);
    if (file === 'scripts/aiInterpreter.js') continue; // checked in tests/ai.test.js
    for (const [call] of source.matchAll(/fetch\([^;]*/g)) assert.match(call, /^fetch\(chrome\.runtime\.getURL\(/, file);
  }
});
