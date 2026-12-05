'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// audio-worklet.js 只能在 AudioWorkletGlobalScope 執行；這裡用 vm 提供最小的替身環境來測試
function loadProcessor() {
  let Cls;
  const posted = [];
  class AudioWorkletProcessor {
    constructor() { this.port = { onmessage: null, postMessage: (m) => posted.push(m) }; }
  }
  const sandbox = { AudioWorkletProcessor, registerProcessor: (_n, c) => (Cls = c), Math, Float32Array, Int16Array };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/renderer/audio-worklet.js'), 'utf8'), sandbox);
  return { proc: new Cls(), posted };
}

// 送入約 `ms` 毫秒、振幅為 amp 的 440 Hz 正弦波（單聲道），回傳最後一塊的 RMS
function feed(proc, posted, amp, ms) {
  const before = posted.length;
  const total = Math.round((16000 * ms) / 1000);
  for (let i = 0; i < total; i += 128) {
    const c = new Float32Array(128);
    for (let k = 0; k < 128; k++) c[k] = amp * Math.sin((2 * Math.PI * 440 * (i + k)) / 16000);
    proc.process([[c]]);
  }
  return posted.slice(before);
}

const rmsOf = (m) => m.rms;

test('動態增益：小聲講話會被放大到接近目標音量', () => {
  const { proc, posted } = loadProcessor();
  const out = feed(proc, posted, 0.02, 6000); // 峰值 0.02 → RMS ≈ 0.014
  assert.ok(rmsOf(out[0]) < 0.03, '一開始尚未放大');
  assert.ok(rmsOf(out.at(-1)) > 0.07, `穩定後應接近 0.1，實際 ${rmsOf(out.at(-1))}`);
});

test('動態增益：已夠大的聲音不被衰減，也不削波', () => {
  const { proc, posted } = loadProcessor();
  const out = feed(proc, posted, 0.5, 2000);
  assert.ok(Math.abs(rmsOf(out.at(-1)) - 0.5 / Math.SQRT2) < 0.01);
});

test('動態增益：底噪低於門檻時不被放大', () => {
  const { proc, posted } = loadProcessor();
  const out = feed(proc, posted, 0.002, 4000); // RMS ≈ 0.0014 < 門檻
  assert.ok(rmsOf(out.at(-1)) < 0.002);
});

test('動態增益：放大量有上限（+24 dB）', () => {
  const { proc, posted } = loadProcessor();
  const out = feed(proc, posted, 0.006, 20000); // RMS ≈ 0.0042，高於門檻但目標需要約 +27 dB
  const cap = (0.006 / Math.SQRT2) * 10 ** (24 / 20);
  assert.ok(rmsOf(out.at(-1)) < cap * 1.02, `不應超過 +24 dB，實際 ${rmsOf(out.at(-1))}`);
  assert.ok(rmsOf(out.at(-1)) > cap * 0.9, '應已放大到接近上限');
});

test('動態增益：講話突然變大時快速縮小，不會長時間過大', () => {
  const { proc, posted } = loadProcessor();
  feed(proc, posted, 0.02, 6000);
  const out = feed(proc, posted, 0.4, 1000);
  assert.ok(rmsOf(out.at(-1)) < 0.4 / Math.SQRT2 * 1.05);
});

test('動態增益：可關閉，關閉後回到原音量', () => {
  const { proc, posted } = loadProcessor();
  proc.port.onmessage({ data: { dynamic: false } });
  const out = feed(proc, posted, 0.02, 3000);
  assert.ok(Math.abs(rmsOf(out.at(-1)) - 0.02 / Math.SQRT2) < 0.002);
});
