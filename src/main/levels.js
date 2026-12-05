'use strict';

/** 16-bit PCM 的 RMS 與峰值（0–1）。 */
function pcmLevel(buf) {
  const n = buf.length >> 1;
  if (!n) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(buf.readInt16LE(i * 2)) / 32768;
    sum += v * v;
    if (v > peak) peak = v;
  }
  return { rms: Math.sqrt(sum / n), peak };
}

/**
 * 每 windowMs 彙總一次音量（取窗內最大 RMS 與峰值），交給 onWindow。
 * 用來事後比對「哪段時間辨識不到」與「當時麥克風實際收到的音量」。
 */
class LevelLogger {
  constructor({ onWindow, windowMs = 1000, now = Date.now }) {
    Object.assign(this, { onWindow, windowMs, now });
    this.t0 = null; // 整段錄音的起點
    this.winStart = null; // 目前時間窗的起點
    this.reset();
  }

  reset() {
    this.rmsMax = 0;
    this.peak = 0;
    this.chMax = [];
  }

  /** @param {number[]} [chRms] 混音前各輸入聲道的 RMS（用來判斷是不是某一聲道沒收到） */
  push(buf, chRms) {
    const t = this.now();
    if (this.t0 === null) this.t0 = this.winStart = t;
    const { rms, peak } = pcmLevel(buf);
    if (rms > this.rmsMax) this.rmsMax = rms;
    if (peak > this.peak) this.peak = peak;
    if (Array.isArray(chRms)) chRms.forEach((v, k) => { if (!(v <= (this.chMax[k] || 0))) this.chMax[k] = v; });
    if (t - this.winStart >= this.windowMs) {
      this.winStart = t;
      this.onWindow({ t: t - this.t0, rms: +this.rmsMax.toFixed(4), peak: +this.peak.toFixed(3), ...(this.chMax.length ? { ch: this.chMax } : {}) });
      this.reset();
    }
  }
}

module.exports = { pcmLevel, LevelLogger };
