'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { srtTime, clock, estimateDuration, TranscriptWriter } = require('../src/main/transcript');
const { parseGlossary, createSettingsStore, DEFAULTS } = require('../src/main/settings');
const { buildSystemPrompt, parseResult } = require('../src/main/translator');
const { loadDotEnv } = require('../src/main/env');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ait-'));

test('srtTime / clock 格式', () => {
  assert.equal(srtTime(3723456), '01:02:03,456');
  assert.equal(clock(3723456), '01:02:03');
  assert.equal(srtTime(-5), '00:00:00,000');
});

test('estimateDuration 有上下限', () => {
  assert.equal(estimateDuration('a'), 1500);
  assert.equal(estimateDuration('字'.repeat(100)), 7000);
});

test('TranscriptWriter 產出五個檔案（跨平臺路徑）', () => {
  const w = new TranscriptWriter(tmp());
  w.add({ id: 1, t: 1000, text: 'Hello', lang: 'en', translation: '你好' });
  w.add({ id: 2, t: 5000, text: '你好', lang: 'zh', translation: 'Hi' });
  for (const f of ['transcript.txt', 'translation.txt', 'bilingual.md', 'subtitles.srt', 'session.jsonl']) {
    assert.ok(fs.existsSync(path.join(w.dir, f)), f);
  }
  const srt = fs.readFileSync(path.join(w.dir, 'subtitles.srt'), 'utf8');
  assert.match(srt, /^1\n00:00:01,000 --> /);
  assert.match(srt, /Hello\n你好/);
  assert.equal(fs.readFileSync(path.join(w.dir, 'session.jsonl'), 'utf8').trim().split('\n').length, 2);
});

test('parseGlossary：英文=中文=日文 多語寫法', () => {
  assert.deepEqual(parseGlossary('stent = 支架 = ステント\nECG=心電圖'), [
    { term: 'stent', target: '支架', forms: ['stent', '支架', 'ステント'] },
    { term: 'ECG', target: '心電圖' },
  ]);
});

test('翻譯 prompt：多語術語以對等清單呈現', () => {
  const p = buildSystemPrompt({ glossary: parseGlossary('stent=支架=ステント') });
  assert.match(p, /Multilingual glossary/);
  assert.match(p, /stent = 支架 = ステント/);
  assert.doesNotMatch(p, /stent => /);
});

test('parseGlossary', () => {
  assert.deepEqual(parseGlossary('# c\nWikimedia\n維基媒體 = Wikimedia\n\n'), [
    { term: 'Wikimedia', target: '' },
    { term: '維基媒體', target: 'Wikimedia' },
  ]);
});

test('settings 持久化並忽略未知欄位', () => {
  const f = path.join(tmp(), 'sub', 'settings.json');
  const s = createSettingsStore(f);
  assert.equal(s.get().fontSize, DEFAULTS.fontSize);
  s.set({ fontSize: 50, bogus: 1 });
  const again = createSettingsStore(f).get();
  assert.equal(again.fontSize, 50);
  assert.equal('bogus' in again, false);
});

test('翻譯 prompt 含路由規則與術語表', () => {
  const p = buildSystemPrompt({ targetLang: 'ja', fallbackLang: 'zh', glossary: [{ term: '維基', target: 'Wiki' }, { term: 'OBS', target: '' }] });
  assert.match(p, /if lang is "ja", translate into Traditional Chinese/);
  assert.match(p, /Otherwise translate into Japanese/);
  assert.match(p, /維基 => Wiki/);
  assert.match(p, /OBS/);
});

test('目標與備援語言相同時自動修正', () => {
  assert.match(buildSystemPrompt({ targetLang: 'en', fallbackLang: 'en' }), /if lang is "en", translate into Traditional Chinese/);
  assert.match(buildSystemPrompt({ targetLang: 'bogus' }), /if lang is "zh", translate into English/);
});

test('parseResult 容錯', () => {
  assert.deepEqual(parseResult('{"lang":"EN","translation":" 你好 "}'), { lang: 'en', translation: '你好' });
  assert.deepEqual(parseResult('```json\n{"lang":"ja","translation":"x"}\n```'), { lang: 'ja', translation: 'x' });
  assert.equal(parseResult('not json'), null);
});

test('loadDotEnv 不覆蓋既有環境變數', () => {
  const f = path.join(tmp(), '.env');
  fs.writeFileSync(f, 'AIT_A=1\r\nAIT_B="two"\n# c\n');
  process.env.AIT_A = 'keep';
  assert.equal(loadDotEnv(f), true);
  assert.equal(process.env.AIT_A, 'keep');
  assert.equal(process.env.AIT_B, 'two');
  assert.equal(loadDotEnv(path.join(tmp(), 'missing')), false);
});

const { TurnSegmenter, joinText } = require('../src/main/segmenter');

test('joinText：中日文不加空格，英文加空格', () => {
  assert.equal(joinText('今天', '活動'), '今天活動');
  assert.equal(joinText('Hello', 'world'), 'Hello world');
  assert.equal(joinText('', 'x'), 'x');
});

function makeTurn(opts = {}) {
  const commits = [];
  const tails = [];
  let timer = null;
  const seg = new TurnSegmenter({
    onCommit: (c) => commits.push(c.text),
    onTail: (t) => tails.push(t),
    schedule: (fn) => ((timer = fn), 1),
    cancel: () => (timer = null),
    ...opts,
  });
  return { seg, commits, tails, fire: () => timer && timer(), hasTimer: () => !!timer };
}

test('TurnSegmenter：連續講話、沒有 final 也會逐句固定', () => {
  const { seg, commits, tails } = makeTurn();
  const full = 'ここ富山県のガレージから北海道に行き、長期極寒車中泊生活します。日本で一番寒いと言われている北海道で車中泊します。アプリで天気予報見てるんですけど';
  // 模擬辨識器每次回傳「到目前為止的累積文字」
  for (let n = 5; n <= full.length; n += 7) seg.update(full.slice(0, n));
  seg.update(full);
  assert.deepEqual(commits, [
    'ここ富山県のガレージから北海道に行き、長期極寒車中泊生活します。',
    '日本で一番寒いと言われている北海道で車中泊します。',
  ]);
  assert.equal(tails[tails.length - 1], 'アプリで天気予報見てるんですけど');
});

test('TurnSegmenter：句末在最尾端時等穩定才 commit', () => {
  const { seg, commits, tails, fire } = makeTurn();
  seg.update('今天的活動開始了。');
  assert.equal(commits.length, 0);
  assert.equal(tails.at(-1), '今天的活動開始了。');
  fire();
  assert.deepEqual(commits, ['今天的活動開始了。']);
  assert.equal(tails.at(-1), '');
});

test('TurnSegmenter：沒有標點時，停頓逾時也會 commit', () => {
  const { seg, commits, fire } = makeTurn();
  seg.update('接下來我們要介紹');
  fire();
  assert.deepEqual(commits, ['接下來我們要介紹']);
});

test('TurnSegmenter：太長的尾巴在逗號處切開', () => {
  const { seg, commits, tails } = makeTurn({ maxChars: 30 });
  seg.update('這是一段很長很長的說明，一直講一直講都沒有句號，講到後面還在繼續講下去而且完全不停');
  assert.ok(commits.length >= 1);
  assert.ok(commits[0].endsWith('，'));
  assert.ok(tails.at(-1).length <= 30);
});

test('TurnSegmenter：final 會 commit 剩餘內容並重置；之後沿用累積文字不會重複', () => {
  const { seg, commits } = makeTurn();
  seg.update('第一句話。第二句還沒完');
  assert.deepEqual(commits, ['第一句話。']);
  seg.update('第一句話。第二句還沒完成。', { final: true });
  assert.deepEqual(commits, ['第一句話。', '第二句還沒完成。']);
  // 辨識器下一輪沿用累積文字：舊的部分不可再送一次
  seg.update('第一句話。第二句還沒完成。第三句開始');
  seg.update('第一句話。第二句還沒完成。第三句開始了。', { final: true });
  assert.deepEqual(commits.slice(2), ['第三句開始了。']);
});

test('TurnSegmenter：數字中的小數點不當句號；flush 送出尾巴', () => {
  const { seg, commits } = makeTurn();
  seg.update('Gemini 3.5 is fast. It works');
  assert.deepEqual(commits, ['Gemini 3.5 is fast.']);
  seg.flush();
  assert.deepEqual(commits, ['Gemini 3.5 is fast.', 'It works']);
});

const { resolveOutputBase } = require('../src/main/paths');

test('輸出資料夾：開發預設放專案 outputs，打包預設放文件，自訂優先', () => {
  const base = { appPath: path.join(path.sep, 'proj'), documentsPath: path.join(path.sep, 'docs') };
  assert.equal(resolveOutputBase({ ...base, isPackaged: false, custom: '' }), path.join(path.sep, 'proj', 'outputs'));
  assert.equal(resolveOutputBase({ ...base, isPackaged: true, custom: '' }), path.join(path.sep, 'docs', 'AI Instant Translator'));
  assert.equal(resolveOutputBase({ ...base, isPackaged: true, custom: '  ' }), path.join(path.sep, 'docs', 'AI Instant Translator'));
  const mine = path.join(os.tmpdir(), 'mine');
  assert.equal(resolveOutputBase({ ...base, isPackaged: true, custom: mine }), path.resolve(mine));
  assert.equal(resolveOutputBase({ ...base, isPackaged: false, custom: mine }), path.resolve(mine));
});
