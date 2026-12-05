// 多聲道（例如 RØDE Wireless GO 接收器的 TX1／TX2 分左右聲道）混成單聲道：
// 只平均「有訊號」的聲道，避免只有單邊有人聲時被靜音那一側拉低 6 dB，或根本只取到靜音聲道。
function mixActive(chans) {
  if (chans.length === 1) return chans[0];
  const energy = chans.map((c) => c.reduce((a, v) => a + v * v, 0));
  const max = Math.max(...energy);
  const use = chans.filter((_, i) => energy[i] > 0 && energy[i] >= max * 0.01);
  if (!use.length) return chans[0];
  const out = new Float32Array(chans[0].length);
  for (const c of use) for (let i = 0; i < out.length; i++) out[i] += c[i] / use.length;
  return out;
}

// 柔和限幅：0.8 以內維持線性，超過後平滑壓向 ±1，避免高增益時硬性削波造成刺耳失真。
function softLimit(x) {
  const a = Math.abs(x);
  if (a <= 0.8) return x;
  const y = 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2);
  return x < 0 ? -y : y;
}

// 動態增益：小聲時自動放大、把講話音量拉到接近固定目標，讓 Gemini 的語音偵測與辨識有足夠的訊號。
// 以每 100ms 區塊的 RMS 估計音量，在 dB 域平滑調整（放大慢、縮小快），區塊內以線性內插避免爆音。
// 區塊 RMS 低於 GATE 視為靜音／底噪，維持原增益不更新，避免把底噪放大。
const AGC = {
  TARGET: 0.1, // 目標 RMS（約 -20 dBFS）
  GATE: 0.003, // 低於此值（約 -50 dBFS）不調整
  MAX_DB: 24, // 最大放大量，避免過度放大底噪
  PEAK: 0.95, // 放大後峰值上限（線性）
  UP: 0.12, // 增益上升的平滑係數（每區塊）
  DOWN: 0.5, // 增益下降的平滑係數（每區塊）
};

/** 依本區塊的 RMS／峰值，從目前增益（dB）算出下一個增益（dB）。 */
function nextGainDb(curDb, rms, peak) {
  if (!(rms >= AGC.GATE)) return curDb;
  let want = 20 * Math.log10(AGC.TARGET / rms);
  if (peak > 0) want = Math.min(want, 20 * Math.log10(AGC.PEAK / peak));
  want = Math.min(Math.max(want, 0), AGC.MAX_DB);
  return curDb + (want - curDb) * (want < curDb ? AGC.DOWN : AGC.UP);
}

// AudioWorklet：累積 100ms（1600 樣本 @16kHz）後，轉成 16-bit PCM 傳回主執行緒。
// 另可由主執行緒送來 { gain } 調整輸入增益（線性倍率），並以柔和限幅避免削波。
class PcmChunker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1600);
    this.n = 0;
    this.gain = 1;
    this.dynamic = true; // 動態增益開關
    this.agcDb = 0; // 目前動態增益（dB）
    this.chE = []; // 各輸入聲道（混音前、增益前）的能量累計，供診斷聲道問題
    this.chN = 0;
    this.port.onmessage = (e) => {
      if (!e.data) return;
      if (e.data.gain > 0) this.gain = e.data.gain;
      if (typeof e.data.dynamic === 'boolean') this.dynamic = e.data.dynamic;
    };
  }
  process(inputs) {
    const chans = inputs[0];
    if (!chans || !chans.length) return true;
    chans.forEach((c, k) => (this.chE[k] = (this.chE[k] || 0) + c.reduce((a, v) => a + v * v, 0)));
    this.chN += chans[0].length;
    const ch = mixActive(chans);
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) {
        const pcm = new Int16Array(this.n);
        let sum = 0;
        let raw = 0;
        let peak = 0;
        for (let j = 0; j < this.n; j++) {
          raw += this.buf[j] * this.buf[j];
          const a = Math.abs(this.buf[j]);
          if (a > peak) peak = a;
        }
        const g0 = 10 ** (this.agcDb / 20);
        if (this.dynamic) this.agcDb = nextGainDb(this.agcDb, Math.sqrt(raw / this.n), peak);
        else this.agcDb += (0 - this.agcDb) * AGC.DOWN; // 關閉時快速回到 0 dB
        const g1 = 10 ** (this.agcDb / 20);
        for (let j = 0; j < this.n; j++) {
          const s = softLimit(this.buf[j] * (g0 + ((g1 - g0) * j) / this.n) * this.gain);
          pcm[j] = s < 0 ? s * 0x8000 : s * 0x7fff;
          sum += s * s;
        }
        const chRms = this.chE.map((e) => +Math.sqrt(e / this.chN).toFixed(4));
        this.chE = [];
        this.chN = 0;
        this.port.postMessage({ pcm: pcm.buffer, rms: Math.sqrt(sum / this.n), ch: chRms }, [pcm.buffer]);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-chunker', PcmChunker);
