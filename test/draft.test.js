'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DraftTranslator } = require('../src/main/draft');

const tick = () => new Promise((r) => setImmediate(r));

function make(overrides = {}) {
  let clock = 0;
  const calls = [];
  const results = [];
  const timers = [];
  const d = new DraftTranslator({
    translate: async (t) => (calls.push(t), { translation: 'T:' + t }),
    onResult: (r) => results.push(r),
    now: () => clock,
    schedule: (fn) => (timers.push(fn), timers.length),
    cancel: () => {},
    ...overrides,
  });
  return { d, calls, results, timers, advance: (ms) => (clock += ms) };
}

test('太短的文字不翻譯', async () => {
  const { d, calls } = make();
  d.update('嗨', 1);
  await tick();
  assert.equal(calls.length, 0);
});

test('節流：間隔內只排程，到時間才送最新文字', async () => {
  const { d, calls, results, timers, advance } = make();
  d.update('今天的活動開始', 1);
  await tick();
  await tick();
  assert.deepEqual(calls, ['今天的活動開始']);
  assert.equal(results.length, 1);

  advance(100);
  d.update('今天的活動正式開始了', 1);
  d.update('今天的活動正式開始了喔', 1);
  await tick();
  assert.equal(calls.length, 1); // 還在間隔內
  assert.equal(timers.length, 1);

  advance(800);
  timers[0]();
  await tick();
  await tick();
  assert.deepEqual(calls, ['今天的活動開始', '今天的活動正式開始了喔']); // 只送最新的
});

test('換句後，舊句的草稿結果被丟棄', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { d, results } = make({ translate: async (t) => (await gate, { translation: 'old:' + t }) });
  d.update('第一句還沒翻完', 1);
  await tick();
  d.reset(2); // 第一句已送出正式翻譯
  release();
  await tick();
  await tick();
  assert.equal(results.length, 0);
});

test('停用時不呼叫、翻譯失敗不拋錯', async () => {
  const off = make();
  off.d.enabled = false;
  off.d.update('一段足夠長的文字', 1);
  await tick();
  assert.equal(off.calls.length, 0);

  const bad = make({ translate: async () => { throw new Error('boom'); } });
  bad.d.update('一段足夠長的文字', 1);
  await tick();
  await tick();
  assert.equal(bad.results.length, 0);
});
