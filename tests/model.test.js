import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultConfig, findItem, moveItem, parseConfig, searchDestination, validateConfig, webURL } from '../src/model.js';
import { createStore } from '../src/store.js';

const sampleItems = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const sampleConfig = () => validateConfig({ ...defaultConfig(), items: structuredClone(sampleItems) });

test('fresh installs contain no shortcuts, folders or images', () => {
  const config = defaultConfig();
  assert.deepEqual(config.items, []);
  assert.equal(config.settings.backgroundImage, '');
  assert.equal(config.settings.backgroundColor, '');
});

test('addresses, ports and queries resolve to the expected destination', () => {
  assert.equal(searchDestination('example.org/docs'), 'https://example.org/docs');
  assert.equal(searchDestination('localhost:8080'), 'https://localhost:8080/');
  assert.equal(searchDestination('HTTP://[::1]:8000'), 'http://[::1]:8000/');
  assert.equal(searchDestination('folders & tabs'), 'https://www.google.com/search?q=folders+%26+tabs');
  assert.equal(searchDestination('site:example.org docs'), 'https://www.google.com/search?q=site%3Aexample.org+docs');
  assert.equal(searchDestination('   '), '');
});

test('rejects unsafe navigation and invalid shortcut addresses', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'file:///tmp/a', 'https://user:pass@example.org', 'https://example.org\\bad']) {
    assert.throws(() => webURL(url));
    assert.throws(() => searchDestination(url));
  }
  assert.throws(() => webURL('plain words'));
});

test('reorders items, moves to a nested folder and rejects cycles', () => {
  const { items } = sampleConfig();
  assert.equal(moveItem(items, 'reference', 'reading', 'before'), true);
  assert.equal(items[0].id, 'reference');
  assert.equal(moveItem(items, 'utilities', 'tools', 'inside'), true);
  assert.equal(moveItem(items, 'converter', 'media', 'inside'), true);
  assert.equal(moveItem(items, 'tools', 'utilities', 'inside'), false);
  assert.deepEqual(findItem(items, 'converter').parents.map(item => item.id), ['media']);
  assert.equal(moveItem(items, 'utilities', '', 'inside'), true);
  assert.equal(items.at(-1).id, 'utilities');
});

test('round trips a full backup and rejects malformed, unsafe or oversized input', () => {
  const config = sampleConfig();
  assert.deepEqual(parseConfig(JSON.stringify(config)), config);
  assert.throws(() => parseConfig('{'));
  assert.throws(() => parseConfig(' '.repeat(3_000_001)));
  assert.throws(() => validateConfig({ ...config, version: 2 }));
  assert.throws(() => validateConfig({ ...config, settings: { columns: 7 } }));
  assert.throws(() => validateConfig({ ...config, settings: { backgroundImage: 'data:image/svg+xml;base64,AAAA' } }));
  assert.throws(() => validateConfig({ ...config, items: [config.items[0], config.items[0]] }));
  const bad = sampleConfig();
  bad.items[0].children[0].url = 'javascript:alert(1)';
  assert.throws(() => validateConfig(bad));
  let child = { id: 'end', kind: 'shortcut', name: 'End', url: 'https://example.org' };
  for (let i = 0; i < 12; ++i) child = { id: 'f' + i, kind: 'folder', name: 'Folder', color: 'blue', children: [child] };
  assert.throws(() => validateConfig({ ...config, items: [child] }), /12 levels/);
});

test('persists configuration and keeps previous data on failure or concurrent change', () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const active = createStore('test', () => storage);
  const other = createStore('test', () => storage);
  const candidate = active.load().config;
  other.load();
  candidate.settings.theme = 'dark';
  assert.equal(active.save(candidate).settings.theme, 'dark');
  assert.equal(createStore('test', () => storage).load().config.settings.theme, 'dark');
  assert.throws(() => other.save(defaultConfig()), /another tab/);
  assert.throws(() => active.save({ ...candidate, version: 5 }), /supported/);
  assert.equal(JSON.parse(data.get('test')).settings.theme, 'dark');
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => active.save(defaultConfig()), /were not saved/);
  data.set('test', '{broken');
  assert.equal(active.load().recovery, true);
  assert.equal(data.get('test'), '{broken');
});
