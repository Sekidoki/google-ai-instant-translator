'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readingUnits, dwellMs, splitPages, RateMeter, Pacer, DEFAULT_CPS } = require('../src/main/pacing');
const { commonPrefix, stabilizeDraft } = require('../src/main/stability');
const { conciseNote } = require('../src/main/translator');

test('readingUnits：中日文 1、其他 0.5；英文每字元 1', () => {
  assert.equal(readingUnits('你好 ab', 'zh'), 2 + 0.5 + 1); // 你、好、空白(.5)、a(.5)、b(.5)
  assert.equal(readingUnits('Hello', 'en'), 5);
});

test('dwellMs：依字數與速度計算，並有下限與上限', () => {
  assert.equal(dwellMs(14, 7), 2000);
  assert.equal(dwellMs(2, 7), 1500); // 最短 1.5 秒
  assert.equal(dwellMs(200, 7), 7000); // 最長 7 秒
  assert.equal(DEFAULT_CPS.zh, 7);
});

test('splitPages：不超過一頁就維持原樣', () => {
  assert.deepEqual(splitPages('今天天氣很好。', 36, 'zh'), ['今天天氣很好。']);
});

test('splitPages：長譯文優先在句末斷開，每頁不超過上限', () => {
  const text = '我們今天要介紹新的編輯工具，它可以幫助新手更快上手。接著會示範如何回報錯誤，並說明後續的處理流程。';
  const pages = splitPages(text, 24, 'zh');
  assert.ok(pages.length >= 2);
  for (const p of pages) assert.ok(readingUnits(p, 'zh') <= 24 * 1.25, p);
  assert.equal(pages.join(''), text);
  assert.ok(pages[0].endsWith('。') || pages[0].endsWith('，'));
});

test('splitPages：最後一頁太短會併入前一頁', () => {
  const pages = splitPages('一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三', 36, 'zh');
  assert.equal(pages.length, 1); // 43 字：超過 36 但剩下的尾巴太短，併回同一頁
});

test('RateMeter：說得比閱讀速度快才要求濃縮', () => {
  let t = 0;
  const m = new RateMeter({ windowMs: 10000, now: () => t });
  assert.equal(m.level(7), 0);
  for (let i = 0; i < 5; i++) {
    t += 2000;
    m.record(10); // 每 2 秒 10 單位 → 5 單位／秒
  }
  assert.equal(m.level(7), 0);
  for (let i = 0; i < 5; i++) {
    t += 1000;
    m.record(12); // 每秒 12 單位
  }
  assert.ok(m.level(7) >= 1);
  t += 60000; // 安靜很久之後恢復
  assert.equal(m.level(7), 0);
});

function makePacer(opts = {}) {
  let t = 0;
  const shown = [];
  const dropped = [];
  const timers = [];
  const pacer = new Pacer({
    show: (p) => shown.push(p),
    cpsFor: () => 7,
    onDrop: (p) => dropped.push(p),
    schedule: (fn, ms) => (timers.push({ fn, at: t + ms }), timers.length),
    cancel: () => {},
    now: () => t,
    ...opts,
  });
  // 前進時間並觸發到期的計時器
  const advance = (ms) => {
    t += ms;
    for (const tm of timers.splice(0)) (tm.at <= t ? tm.fn() : timers.push(tm));
  };
  return { pacer, shown, dropped, advance, now: () => t };
}

test('Pacer：第一頁立即顯示，後面的頁等前一頁停留完才換', () => {
  const { pacer, shown, advance } = makePacer();
  pacer.enqueue({ id: 1, orig: 'a', lang: 'zh', translation: '今天的活動由維基媒體社群舉辦。' }); // 15 字 → 約 2.1 秒
  pacer.enqueue({ id: 2, orig: 'b', lang: 'zh', translation: '第二句。' });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].text, '今天的活動由維基媒體社群舉辦。');
  assert.equal(shown[0].dwellMs, Math.round((15 / 7) * 1000));
  advance(1000);
  assert.equal(shown.length, 1); // 還沒讀完，不換頁
  advance(1500);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].id, 2);
});

test('Pacer：落後超過門檻時丟掉最舊的頁，保留最新', () => {
  const { pacer, shown, dropped } = makePacer({ skipAfterMs: 5000 });
  for (let i = 1; i <= 6; i++) {
    pacer.enqueue({ id: i, orig: 'x', lang: 'zh', translation: '這是一句大約十五個字左右的譯文內容喔。' });
  }
  assert.ok(dropped.length >= 1);
  assert.equal(shown[0].id, 1); // 已經在顯示的不會被丟
  assert.ok(pacer.waitMs() <= 5000 + 7000);
  assert.ok(dropped.every((d) => d.id !== 6)); // 最新的一定保留
});

test('Pacer：長句分成多頁，編號與總頁數正確', () => {
  const { pacer, shown, advance } = makePacer();
  pacer.enqueue({ id: 1, orig: 'o', lang: 'zh', translation: '甲乙丙丁戊己庚辛壬癸。'.repeat(5) });
  assert.equal(shown[0].index, 0);
  assert.ok(shown[0].count >= 2);
  advance(7000);
  assert.equal(shown[1].index, 1);
});

test('穩定化：只顯示連續兩次草稿都同意的前綴', () => {
  assert.equal(commonPrefix('今天的活動', '今天的會議'), '今天的');
  assert.equal(stabilizeDraft('', '', 'Today is'), ''); // 第一次：沒有共識，先不顯示
  assert.equal(stabilizeDraft('', 'Today is', 'Today is the'), 'Today is');
});

test('穩定化：已顯示的字只增不減，矛盾時維持原樣', () => {
  assert.equal(stabilizeDraft('Today is', 'Today is the', 'Today is the event'), 'Today is the');
  assert.equal(stabilizeDraft('Today is the', 'Today is the event', 'Today it is'), 'Today is the'); // 矛盾：不改寫
  assert.equal(stabilizeDraft('Today is the', 'Today is the event', 'Today is'), 'Today is the'); // 縮短：不收回
});

test('濃縮提示：兩個等級用不同的長度目標，且禁止加料', () => {
  assert.match(conciseNote(1), /75%/);
  assert.match(conciseNote(2), /60%/);
  assert.match(conciseNote(1), /Never add information/);
});
