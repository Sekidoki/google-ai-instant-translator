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

// AudioWorklet：累積 100ms（1600 樣本 @16kHz）後，轉成 16-bit PCM 傳回主執行緒。
// 另可由主執行緒送來 { gain } 調整輸入增益（線性倍率），超過範圍時削波。
class PcmChunker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1600);
    this.n = 0;
    this.gain = 1;
    this.port.onmessage = (e) => { if (e.data && e.data.gain > 0) this.gain = e.data.gain; };
  }
  process(inputs) {
    const chans = inputs[0];
    if (!chans || !chans.length) return true;
    const ch = mixActive(chans);
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) {
        const pcm = new Int16Array(this.n);
        let sum = 0;
        for (let j = 0; j < this.n; j++) {
          const s = Math.max(-1, Math.min(1, this.buf[j] * this.gain));
          pcm[j] = s < 0 ? s * 0x8000 : s * 0x7fff;
          sum += s * s;
        }
        this.port.postMessage({ pcm: pcm.buffer, rms: Math.sqrt(sum / this.n) }, [pcm.buffer]);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-chunker', PcmChunker);
