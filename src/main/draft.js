'use strict';

/**
 * 句子還沒講完時的「草稿翻譯」排程：
 *  - 同一時間只送一個請求（最新優先），回來時若已過期就丟棄。
 *  - 兩次請求至少間隔 minIntervalMs，文字至少 minChars 字，且與上次不同。
 */
class DraftTranslator {
  constructor({ translate, onResult, minIntervalMs = 800, minChars = 6, now = Date.now, schedule = setTimeout, cancel = clearTimeout }) {
    Object.assign(this, { translate, onResult, minIntervalMs, minChars, now, schedule, cancel });
    this.gen = 0;
    this.last = '';
    this.lastAt = -Infinity;
    this.busy = false;
    this.latest = null;
    this.timer = null;
    this.enabled = true;
  }

  /** 更新目前草稿原文。gen 是這句的編號，換句時編號會變。 */
  update(text, gen) {
    this.latest = { text, gen };
    this._maybeRun();
  }

  /** 句子已送出正式翻譯：丟掉進行中的草稿。 */
  reset(newGen) {
    this.gen = newGen;
    this.last = '';
    this.latest = null;
    this.cancel(this.timer);
    this.timer = null;
  }

  _maybeRun() {
    if (!this.enabled || this.busy || !this.latest) return;
    const { text, gen } = this.latest;
    if ([...text].length < this.minChars || text === this.last) return;
    const wait = this.minIntervalMs - (this.now() - this.lastAt);
    if (wait > 0) {
      if (!this.timer) {
        this.timer = this.schedule(() => {
          this.timer = null;
          this._maybeRun();
        }, wait);
      }
      return;
    }
    this.busy = true;
    this.last = text;
    this.lastAt = this.now();
    this.gen = gen;
    Promise.resolve()
      .then(() => this.translate(text))
      .then((r) => {
        if (this.gen === gen && this.latest && this.latest.gen === gen) {
          this.onResult({ gen, text, translation: r.translation });
        }
      })
      .catch(() => {}) // 草稿失敗不影響正式翻譯
      .finally(() => {
        this.busy = false;
        this._maybeRun();
      });
  }
}

module.exports = { DraftTranslator };
