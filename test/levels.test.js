'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pcmLevel, LevelLogger } = require('../src/main/levels');

const pcm = (...v) => Buffer.from(Int16Array.from(v).buffer);

test('pcmLevel：靜音為 0，滿幅為 1', () => {
  assert.deepEqual(pcmLevel(pcm(0, 0, 0)), { rms: 0, peak: 0 });
  const full = pcmLevel(pcm(-32768, -32768));
  assert.equal(full.peak, 1);
  assert.equal(full.rms, 1);
  assert.deepEqual(pcmLevel(Buffer.alloc(0)), { rms: 0, peak: 0 });
});

test('LevelLogger：每個時間窗彙總一次，取窗內最大值', () => {
  let t = 0;
  const out = [];
  const lg = new LevelLogger({ onWindow: (w) => out.push(w), windowMs: 1000, now: () => t });
  lg.push(pcm(3277, 3277)); // 0.1
  t = 500; lg.push(pcm(16384, 16384)); // 0.5
  assert.equal(out.length, 0);
  t = 1000; lg.push(pcm(0, 0));
  assert.deepEqual(out, [{ t: 1000, rms: 0.5, peak: 0.5 }]);
  t = 2000; lg.push(pcm(0, 0));
  assert.deepEqual(out[1], { t: 2000, rms: 0, peak: 0 });
  // 每 100ms 一塊：一秒內只會輸出一筆，而不是每塊都輸出
  const out2 = [];
  let t2 = 0;
  const lg2 = new LevelLogger({ onWindow: (w) => out2.push(w), windowMs: 1000, now: () => t2 });
  for (t2 = 0; t2 <= 3000; t2 += 100) lg2.push(pcm(0, 0));
  assert.equal(out2.length, 3);
});

test('LevelLogger：記錄各輸入聲道的窗內最大 RMS', () => {
  let t = 0;
  const out = [];
  const lg = new LevelLogger({ onWindow: (w) => out.push(w), windowMs: 1000, now: () => t });
  lg.push(pcm(0, 0), [0.1, 0]);
  t = 500; lg.push(pcm(0, 0), [0.05, 0.2]);
  t = 1000; lg.push(pcm(0, 0), [0, 0]);
  assert.deepEqual(out[0].ch, [0.1, 0.2]);
});
