'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mergeGlossaries, normalizeGlossaries, parseImport, exportCsv } = require('../src/main/glossary');
const { createGlossaryStore, applyState, sanitizeName, validId } = require('../src/main/glossary-store');
const { resolveGlossaryDir } = require('../src/main/paths');

test('mergeGlossaries：只合併已啟用；重複詞以排前面者為準；不分大小寫', () => {
  const list = [
    { id: 'a', name: 'A', category: '醫療', enabled: true, text: 'OBS\nAPI=應用程式介面' },
    { id: 'b', name: 'B', enabled: false, text: '停用的詞' },
    { id: 'c', name: 'C', enabled: true, text: 'api=別的譯法\n維基媒體=Wikimedia' },
  ];
  assert.deepEqual(mergeGlossaries(list), [
    { term: 'OBS', target: '' },
    { term: 'API', target: '應用程式介面' },
    { term: '維基媒體', target: 'Wikimedia' },
  ]);
  assert.deepEqual(mergeGlossaries(undefined), []);
});

test('normalizeGlossaries：補 id、截斷、容忍壞資料', () => {
  const r = normalizeGlossaries([null, 5, { id: 'x', name: '', text: 123 }, { id: 'x', name: 'dup' }]);
  assert.equal(r.length, 2);
  assert.notEqual(r[0].id, r[1].id);
  assert.equal(r[0].name, '未命名');
  assert.equal(r[0].enabled, true);
});

test('parseImport：txt 為單一術語表，檔名當名稱', () => {
  const r = parseImport('醫學.txt', '﻿# c\n心肌梗塞=myocardial infarction\nECG');
  assert.equal(r.length, 1);
  assert.equal(r[0].name, '醫學');
  assert.equal(r[0].text, '心肌梗塞=myocardial infarction\nECG');
});

test('parseImport：csv 有分類欄時依分類拆分，並處理引號與標題列', () => {
  const csv = '原文,譯文,分類\r\nstent,支架,醫療\r\n"a,b",甲乙,法律\r\nplaintiff,原告,法律\r\n';
  const r = parseImport('mix.csv', csv);
  assert.deepEqual(r.map((g) => [g.name, g.category]), [['mix・醫療', '醫療'], ['mix・法律', '法律']]);
  assert.equal(r[1].text, 'a,b=甲乙\nplaintiff=原告');
});

test('parseImport：csv 沒有分類時只有一份；空檔回傳空陣列', () => {
  assert.equal(parseImport('x.csv', 'a,b\nc').length, 1);
  assert.deepEqual(parseImport('x.txt', '# 只有註解'), []);
});

test('多語寫法：txt 匯入保留、CSV 匯出再匯入可往返', () => {
  const t = parseImport('m.txt', 'stent=支架=ステント');
  assert.equal(t[0].text, 'stent=支架=ステント');
  const list = [{ id: 'a', name: 'A', enabled: true, text: 'stent=支架=ステント' }];
  assert.equal(parseImport('o.csv', exportCsv(list))[0].text, 'stent=支架=ステント');
  assert.deepEqual(mergeGlossaries(list)[0].forms, ['stent', '支架', 'ステント']);
});

test('exportCsv 與 parseImport 可往返', () => {
  const list = [{ id: 'a', name: 'A', category: '財經', enabled: true, text: 'IPO=首次公開發行\nETF' }];
  const back = parseImport('o.csv', exportCsv(list));
  assert.equal(back[0].category, '財經');
  assert.equal(back[0].text, 'IPO=首次公開發行\nETF');
});

// ---------- 術語表資料夾 ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gl-'));

test('資料夾：新增、分類標頭往返、同名自動加編號', () => {
  const dir = tmp();
  const st = createGlossaryStore(path.join(dir, 'glossaries')); // 資料夾不存在也要能建立
  const a = st.save({ name: '醫學', category: '醫療', text: 'ECG\n支架=stent' });
  const b = st.save({ name: '醫學', text: 'x' });
  assert.equal(a.id, '醫學.txt');
  assert.equal(b.id, '醫學 2.txt');
  assert.equal(fs.readFileSync(path.join(st.dir, a.id), 'utf8'), '# 分類: 醫療\nECG\n支架=stent\n');
  const back = st.list().find((g) => g.id === a.id);
  assert.deepEqual([back.category, back.text.trim()], ['醫療', 'ECG\n支架=stent']);
  fs.rmSync(dir, { recursive: true });
});

test('資料夾：改名會改檔名；使用者手動放入的 .txt 也會被讀到，其他檔案忽略', () => {
  const dir = tmp();
  const st = createGlossaryStore(dir);
  const a = st.save({ name: 'A', text: 'k' });
  const r = st.save({ id: a.id, name: 'B', text: 'k' });
  assert.equal(r.id, 'B.txt');
  assert.equal(fs.existsSync(path.join(dir, 'A.txt')), false);
  fs.writeFileSync(path.join(dir, '手動.txt'), '﻿# category: 法律\r\n原告\r\n');
  fs.writeFileSync(path.join(dir, 'note.md'), 'ignore');
  fs.writeFileSync(path.join(dir, '.hidden.txt'), 'ignore');
  const ids = st.list().map((g) => g.id).sort();
  assert.deepEqual(ids, ['B.txt', '手動.txt'].sort());
  assert.equal(st.list().find((g) => g.id === '手動.txt').category, '法律');
  fs.rmSync(dir, { recursive: true });
});

test('資料夾：擋路徑穿越與非法檔名；刪除可注入資源回收筒', async () => {
  const dir = tmp();
  const st = createGlossaryStore(dir);
  assert.equal(validId('../x.txt'), false);
  assert.equal(validId('a/b.txt'), false);
  assert.equal(validId('a.csv'), false);
  assert.equal(await st.remove('../../etc.txt'), false);
  const e = st.save({ id: '../../evil.txt', name: '../../evil', text: '1' });
  assert.equal(path.dirname(path.join(dir, e.id)), dir);
  assert.equal(sanitizeName('a:b*c?'), 'a b c');
  assert.equal(sanitizeName('CON'), '術語表 CON');
  const trashed = [];
  assert.equal(await st.remove(e.id, async (p) => { trashed.push(p); fs.rmSync(p); }), true);
  assert.equal(trashed.length, 1);
  fs.rmSync(dir, { recursive: true });
});

test('applyState：依個人順序排列、停用清單；新檔案預設啟用並排在最後', () => {
  const entries = [{ id: 'a.txt' }, { id: 'b.txt' }, { id: 'c.txt' }];
  const r = applyState(entries, { order: ['c.txt', 'a.txt'], off: ['a.txt'] });
  assert.deepEqual(r.map((g) => [g.id, g.enabled]), [['c.txt', true], ['a.txt', false], ['b.txt', true]]);
  assert.deepEqual(applyState(entries, undefined).map((g) => g.id), ['a.txt', 'b.txt', 'c.txt']);
});

test('resolveGlossaryDir：開發在專案 glossaries，打包在文件資料夾', () => {
  assert.equal(resolveGlossaryDir({ isPackaged: false, appPath: '/app', documentsPath: '/doc' }), path.join('/app', 'glossaries'));
  assert.equal(
    resolveGlossaryDir({ isPackaged: true, appPath: '/app', documentsPath: '/doc' }),
    path.join('/doc', 'AI Instant Translator', 'glossaries')
  );
});

test('resolveGlossaryDir：使用者指定的資料夾優先', () => {
  assert.equal(
    resolveGlossaryDir({ isPackaged: true, appPath: '/app', documentsPath: '/doc', custom: '/x/術語' }),
    path.resolve('/x/術語')
  );
  assert.equal(
    resolveGlossaryDir({ isPackaged: false, appPath: '/app', documentsPath: '/doc', custom: '  ' }),
    path.join('/app', 'glossaries')
  );
});
