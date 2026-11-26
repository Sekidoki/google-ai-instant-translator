'use strict';

const CJK = /[　-〿぀-ヿ㐀-鿿＀-￯]/;

/**
 * 每秒閱讀字數預設值（以「閱讀單位」計）。
 *  - zh：Netflix 臺灣正體中文成人節目上限為 9 字／秒、兒童 7 字／秒；這裡取較保守的 7。
 *  - en：Netflix 英文成人 20、兒童 17 字元／秒；這裡取較保守的 15。
 *  - ja：未找到官方數字，5 是未驗證的保守值，請依觀眾調整。
 */
const DEFAULT_CPS = { zh: 7, ja: 5, en: 15 };
/** 一頁字幕的最大閱讀單位（約兩行） */
const MAX_UNITS = { zh: 36, ja: 36, en: 80 };

const MIN_DWELL_MS = 1500;
const MAX_DWELL_MS = 7000; // Netflix：單則字幕最長 7 秒

/** 中日文一字算 1，其他字元算 0.5；英文每個字元算 1。 */
function readingUnits(text, lang) {
  let u = 0;
  for (const ch of String(text || '')) u += lang === 'en' ? 1 : CJK.test(ch) ? 1 : 0.5;
  return u;
}

function dwellMs(units, cps) {
  return Math.round(Math.min(MAX_DWELL_MS, Math.max(MIN_DWELL_MS, (units / cps) * 1000)));
}

const STRONG = /[。！？!?]/;
const SOFT = /[，、；：,;:\s]/;

/** 把長譯文切成「頁」：優先在句末、其次在逗號或空白處斷開。 */
function splitPages(text, maxUnits, lang) {
  let rest = String(text || '').trim();
  const pages = [];
  while (readingUnits(rest, lang) > maxUnits) {
    let u = 0;
    let limit = 0;
    for (let i = 0; i < rest.length; i++) {
      u += lang === 'en' ? 1 : CJK.test(rest[i]) ? 1 : 0.5;
      if (u > maxUnits) break;
      limit = i + 1;
    }
    let cut = -1;
    const low = Math.floor(limit * 0.5);
    for (let i = limit - 1; i >= low && cut < 0; i--) if (STRONG.test(rest[i])) cut = i + 1;
    for (let i = limit - 1; i >= low && cut < 0; i--) if (SOFT.test(rest[i])) cut = i + 1;
    if (cut < 0) cut = limit || 1;
    pages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    // 最後一頁太短就併入前一頁，避免一頁只有幾個字
    const prev = pages[pages.length - 1];
    if (prev && readingUnits(rest, lang) < maxUnits * 0.25 && readingUnits(prev + rest, lang) <= maxUnits * 1.25) {
      pages[pages.length - 1] = prev + (lang === 'en' ? ' ' : '') + rest;
    } else {
      pages.push(rest);
    }
  }
  return pages.filter(Boolean);
}

/** 追蹤最近一段時間內「需要被閱讀」的字數速率，用來判斷是否要濃縮譯文。 */
class RateMeter {
  constructor({ windowMs = 15000, now = Date.now } = {}) {
    this.windowMs = windowMs;
    this.now = now;
    this.events = [];
  }

  record(units) {
    this.events.push({ t: this.now(), u: units });
    this._prune();
  }

  _prune() {
    const cutoff = this.now() - this.windowMs;
    while (this.events.length && this.events[0].t < cutoff) this.events.shift();
  }

  /** 每秒單位數（視窗尚未填滿時偏低，所以開場不會誤判需要濃縮） */
  rate() {
    this._prune();
    return this.events.reduce((s, e) => s + e.u, 0) / (this.windowMs / 1000);
  }

  /** 0＝照實翻譯，1＝精簡（約 75%），2＝大幅精簡（約 60%） */
  level(cps) {
    const r = this.rate();
    if (r > cps * 1.5) return 2;
    if (r > cps * 1.1) return 1;
    return 0;
  }
}

/**
 * 分頁字幕的排程：每頁至少停留「字數 ÷ 閱讀速度」；後面的頁排隊等待。
 * 排隊等待超過 skipAfterMs 時，丟掉最舊的頁（逐字稿檔案仍完整保留），避免字幕越落越後。
 */
class Pacer {
  constructor({ show, cpsFor, skipAfterMs = 10000, onDrop = () => {}, schedule = setTimeout, cancel = clearTimeout, now = Date.now }) {
    Object.assign(this, { show, cpsFor, skipAfterMs, onDrop, schedule, cancel, now });
    this.queue = [];
    this.current = null;
    this.timer = null;
  }

  _dwell(p) {
    return dwellMs(p.units, this.cpsFor(p.lang));
  }

  /** 目前這頁還要多久，加上排隊中所有頁的停留時間 */
  waitMs() {
    let w = this.current ? Math.max(0, this.current.endAt - this.now()) : 0;
    for (const p of this.queue) w += this._dwell(p);
    return w;
  }

  enqueue({ id, orig, lang, translation }) {
    const pages = splitPages(translation, MAX_UNITS[lang] || MAX_UNITS.zh, lang);
    pages.forEach((text, index) =>
      this.queue.push({ id, orig, lang, text, index, count: pages.length, units: readingUnits(text, lang) })
    );
    while (this.queue.length > 1 && this.waitMs() > this.skipAfterMs) this.onDrop(this.queue.shift());
    this._pump();
  }

  _pump() {
    this.cancel(this.timer);
    this.timer = null;
    const now = this.now();
    if (this.current && now < this.current.endAt) {
      this.timer = this.schedule(() => this._pump(), this.current.endAt - now);
      return;
    }
    if (!this.queue.length) {
      this.current = null;
      return;
    }
    const p = this.queue.shift();
    const d = this._dwell(p);
    this.current = { p, endAt: now + d };
    this.show({ ...p, dwellMs: d });
    this.timer = this.schedule(() => this._pump(), d);
  }

  clear() {
    this.cancel(this.timer);
    this.timer = null;
    this.queue = [];
    this.current = null;
  }
}

module.exports = { DEFAULT_CPS, MAX_UNITS, readingUnits, dwellMs, splitPages, RateMeter, Pacer };
