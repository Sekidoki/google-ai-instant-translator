'use strict';
const { EventEmitter } = require('node:events');
const { GoogleGenAI, Modality } = require('@google/genai');
const { TRANSCRIBE_MODEL, ROTATE_SOFT_MS, ROTATE_HARD_MS } = require('./models');

const MAX_QUEUE = 100; // 約 10 秒音訊（每塊 100ms）

/**
 * 封裝 Gemini Live 逐字辨識：
 *  - 事件：'interim'(text) / 'final'(text) / 'status'(string) / 'error'(Error)
 *  - 因單一工作階段約 10 分鐘上限，會在句子結束時主動換線，斷線時自動重連。
 */
class TranscribeSession extends EventEmitter {
  constructor({ apiKey, languageHints = [], vocabulary = [] }) {
    super();
    this.ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    this.languageHints = languageHints;
    this.vocabulary = vocabulary;
    this.running = false;
    this.handle = null;
    this.queue = [];
    this.wantRotate = false;
    this.rotating = false;
    this.timers = [];
    this.retry = 0;
  }

  _config() {
    const transcription = { languageCodes: this.languageHints };
    if (this.vocabulary.length) transcription.customVocabulary = this.vocabulary.slice(0, 1000);
    return { responseModalities: [Modality.TEXT], inputAudioTranscription: transcription };
  }

  async _open() {
    const h = { session: null, closed: false };
    h.session = await this.ai.live.connect({
      model: TRANSCRIBE_MODEL,
      config: this._config(),
      callbacks: {
        onopen: () => {},
        onmessage: (msg) => this._onMessage(msg),
        onerror: (e) => this.emit('error', new Error(e?.message || String(e))),
        onclose: (e) => {
          h.closed = true;
          if (this.running && h === this.handle) this._reconnect(e?.reason);
        },
      },
    });
    return h;
  }

  _onMessage(msg) {
    const c = msg.serverContent;
    if (!c) return;
    if (c.interimInputTranscription?.text) this.emit('interim', c.interimInputTranscription.text);
    const fin = c.inputTranscription?.text;
    if (fin && fin.trim()) {
      this.emit('final', fin);
      if (this.wantRotate) this._rotate();
    }
  }

  async start() {
    this.running = true;
    this.handle = await this._open();
    this.emit('status', 'connected');
    this._armRotation();
  }

  _armRotation() {
    this._clearTimers();
    this.wantRotate = false;
    this.timers.push(setTimeout(() => (this.wantRotate = true), ROTATE_SOFT_MS));
    this.timers.push(setTimeout(() => this._rotate(), ROTATE_HARD_MS));
  }

  _clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  async _rotate() {
    if (!this.running || this.rotating) return;
    this.rotating = true;
    try {
      const next = await this._open();
      const old = this.handle;
      this.handle = next;
      this._flush();
      this._armRotation();
      this.emit('status', 'rotated');
      try {
        old.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        /* 舊連線可能已關閉 */
      }
      setTimeout(() => {
        try {
          old.session.close();
        } catch {
          /* ignore */
        }
      }, 3000);
    } catch (e) {
      this.emit('error', e);
    } finally {
      this.rotating = false;
    }
  }

  async _reconnect(reason) {
    if (!this.running) return;
    this.handle = null;
    const delay = Math.min(1000 * 2 ** this.retry++, 10000);
    this.emit('status', `reconnecting (${reason || 'closed'})`);
    await new Promise((r) => setTimeout(r, delay));
    if (!this.running) return;
    try {
      this.handle = await this._open();
      this.retry = 0;
      this._flush();
      this._armRotation();
      this.emit('status', 'connected');
    } catch (e) {
      this.emit('error', e);
      this._reconnect(e.message);
    }
  }

  _flush() {
    const q = this.queue;
    this.queue = [];
    for (const b64 of q) this._send(b64);
  }

  _send(b64) {
    try {
      this.handle.session.sendRealtimeInput({ audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } });
    } catch (e) {
      this.emit('error', e);
    }
  }

  /** @param {Buffer} buf 16-bit 16kHz mono PCM */
  sendAudio(buf) {
    if (!this.running) return;
    const b64 = Buffer.from(buf).toString('base64');
    if (this.handle && !this.handle.closed) return this._send(b64);
    this.queue.push(b64);
    if (this.queue.length > MAX_QUEUE) this.queue.shift();
  }

  stop() {
    this.running = false;
    this._clearTimers();
    const h = this.handle;
    this.handle = null;
    if (h) {
      try {
        h.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        try {
          h.session.close();
        } catch {
          /* ignore */
        }
      }, 1500);
    }
  }
}

module.exports = { TranscribeSession };
