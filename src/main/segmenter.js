'use strict';

const CJK = /[　-〿぀-ヿ㐀-鿿＀-￯]/;
// 句末標點（可帶後括號／引號）。半形「.」只在後面是空白或結尾時才算，避免切斷 3.5 這類數字。
const TERMINATOR = /(?:[。！？!?…]+|\.+(?=\s|$))["'”’）)」』]*/;
const SOFT_BREAK = /[、，,;；：:\s]/;

/** 中日文之間不加空格，拉丁文字之間加空格。 */
function joinText(a, b) {
  if (!a) return b;
  if (!b) return a;
  const last = a[a.length - 1];
  const first = b[0];
  return CJK.test(last) || CJK.test(first) ? a + b : a + ' ' + b;
}

/**
 * 在「我們這一側」把持續成長的辨識文字切成句子。
 *
 * 為什麼不用辨識器的 final？連續講話時 final 只在語音停頓時才出現（實測 67 秒後才第一次），
 * 無法當句子邊界。這裡改為：每次 update(text) 收到「這一輪累積到目前的完整文字」，
 *  1. 句末標點之後還有字 → 該句已封閉，立即 commit（固定下來，不再變動）
 *  2. 句末標點在最尾端 → 等 settleMs 沒有變動才 commit（避免辨識器還在補字）
 *  3. 沒有標點但超過 pauseMs 沒有新字 → 視為停頓，commit
 *  4. 尚未結束的尾巴超過 maxChars → 在最後一個逗號／空白處切開，避免尾巴無限增長
 * 尾巴（尚未 commit 的部分）透過 onTail 回報，供畫面以「浮動」樣式顯示。
 *
 * final=true 表示這一輪結束：commit 全部剩餘文字並重置。
 */
class TurnSegmenter {
  constructor({
    onCommit,
    onTail = () => {},
    maxChars = 80,
    settleMs = 700,
    pauseMs = 1800,
    keepChars = 6,
    schedule = setTimeout,
    cancel = clearTimeout,
    now = Date.now,
  }) {
    Object.assign(this, { onCommit, onTail, maxChars, settleMs, pauseMs, keepChars, schedule, cancel, now });
    this.committed = ''; // 這一輪已 commit 的前綴
    this.full = ''; // 這一輪目前收到的完整文字
    this.prevFull = ''; // 上一輪的完整文字（用來偵測辨識器是否沿用累積文字）
    this.timer = null;
  }

  _commit(raw) {
    this.committed += raw;
    const text = raw.trim();
    if (text) this.onCommit({ text, at: this.now() });
  }

  update(text, { final = false } = {}) {
    text = String(text || '');
    this.cancel(this.timer);
    this.timer = null;

    // 新一輪卻沿用上一輪的累積文字：把上一輪視為已 commit
    if (!this.committed && this.prevFull.length > 8 && text.startsWith(this.prevFull)) {
      this.committed = this.prevFull;
    }
    // 辨識器修改了已 commit 的部分：以新文字的同長度前綴為準（已送出的無法收回）
    this.committed = text.slice(0, Math.min(this.committed.length, text.length));
    this.full = text;

    let tail = text.slice(this.committed.length);
    let endsOnTerminator = false;

    for (;;) {
      const m = TERMINATOR.exec(tail);
      if (!m) break;
      const end = m.index + m[0].length;
      if (tail.slice(end).trim() === '' && !final) {
        endsOnTerminator = true; // 句子正好結束在最尾端，先等它穩定
        break;
      }
      this._commit(tail.slice(0, end));
      tail = tail.slice(end);
    }

    // 沒有標點的長尾巴：在逗號或空白處切開
    while (tail.length > this.maxChars && !final) {
      const limit = Math.max(0, tail.length - this.keepChars);
      let cut = -1;
      for (let i = Math.min(limit, this.maxChars) - 1; i >= this.maxChars * 0.4; i--) {
        if (SOFT_BREAK.test(tail[i])) {
          cut = i + 1;
          break;
        }
      }
      if (cut < 0) cut = this.maxChars; // 找不到適合的位置：硬切
      this._commit(tail.slice(0, cut));
      tail = tail.slice(cut);
    }

    if (final) {
      if (tail.trim()) this._commit(tail);
      this.prevFull = text;
      this.committed = '';
      this.full = '';
      this.onTail('');
      return;
    }

    this.onTail(tail.trim());
    if (tail.trim()) {
      this.timer = this.schedule(() => this._settle(), endsOnTerminator ? this.settleMs : this.pauseMs);
    }
  }

  /** 停頓或穩定後：把尾巴整段 commit。 */
  _settle() {
    this.timer = null;
    const tail = this.full.slice(this.committed.length);
    if (tail.trim()) this._commit(tail);
    this.onTail('');
  }

  /** 停止時：把尚未結束的內容全部送出。 */
  flush() {
    this.cancel(this.timer);
    this.timer = null;
    const tail = this.full.slice(this.committed.length);
    if (tail.trim()) this._commit(tail);
    this.prevFull = this.full;
    this.committed = '';
    this.full = '';
    this.onTail('');
  }
}

module.exports = { TurnSegmenter, joinText, TERMINATOR };
