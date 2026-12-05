'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { TranscribeSession } = require('./session');
const { Translator, LANGS } = require('./translator');
const { TranscriptWriter } = require('./transcript');
const { mergeGlossaries } = require('./glossary');
const { TurnSegmenter } = require('./segmenter');
const { DraftTranslator } = require('./draft');
const { stabilizeDraft } = require('./stability');
const { LevelLogger } = require('./levels');
const { DEFAULT_CPS, RateMeter, Pacer, readingUnits } = require('./pacing');

const MAX_RECENT = 8; // 即時模式畫面上保留的最近句數（更舊的只存在檔案裡）

/**
 * 串接：音訊 → 逐字辨識 → 切句 → 翻譯 → 字幕 overlay + 逐字稿檔。
 *
 * 'overlay' 事件（displayMode 決定用哪一種）：
 *   分頁模式 { page: {id, orig, text, index, count, dwellMs} }   一頁一頁顯示，停留時間依閱讀速度計算
 *   即時模式 { view: {sentences:[{id,text,translation}], tail:{text,translation}} }  連續捲動
 * 其他事件：'log'(entry) / 'status'(string) / 'error'(Error) / 'dropped'(page)
 */
class Pipeline extends EventEmitter {
  constructor({ apiKey, settings, outputBase }) {
    super();
    const glossary = mergeGlossaries(settings.glossaries);
    this.settings = settings;
    this.paged = settings.displayMode !== 'live';
    this.targetLang = LANGS.includes(settings.targetLang) ? settings.targetLang : 'zh';
    this.fallbackLang =
      LANGS.includes(settings.fallbackLang) && settings.fallbackLang !== this.targetLang
        ? settings.fallbackLang
        : this.targetLang === 'en' ? 'zh' : 'en';

    this.session = new TranscribeSession({
      apiKey,
      languageHints: settings.languageHints,
      vocabulary: glossary.map((g) => g.term),
    });
    this.translator = new Translator({
      apiKey,
      targetLang: this.targetLang,
      fallbackLang: this.fallbackLang,
      glossary,
    });
    this.writer = new TranscriptWriter(outputBase);
    this.startedAt = 0;
    this.id = 0;
    this.chain = Promise.resolve(); // 保證正式譯文依序完成與顯示
    this.archive = Promise.resolve(); // 濃縮時，另外翻一份完整版存檔
    this.recent = [];
    this.tail = { text: '', translation: '' };
    this.draftPrevRaw = '';

    this.meter = new RateMeter();
    this.pacer = new Pacer({
      cpsFor: (lang) => this.cpsFor(lang),
      show: (page) => this.emit('overlay', { page }),
      onDrop: (page) => this.emit('dropped', page),
    });

    this.turn = new TurnSegmenter({
      onCommit: (s) => this._onSentence(s),
      onTail: (t) => this._onTail(t),
    });
    this.draft = new DraftTranslator({
      translate: (t) => this.translator.translate(t, { draft: true, previous: this.tail.translation }),
      onResult: (r) => this._onDraft(r),
    });
    // 分頁模式不顯示尾巴，不需要即時草稿翻譯
    this.draft.enabled = !this.paged && settings.draftTranslate !== false;

    // 辨識事件一律記錄，方便確認 Live API 的實際行為
    this.session.on('interim', (text) => {
      this._debug('interim', text);
      this.turn.update(text);
    });
    this.session.on('final', (text) => {
      this._debug('final', text);
      this.turn.update(text, { final: true });
    });
    this.session.on('status', (s) => this.emit('status', s));
    this.session.on('error', (e) => this.emit('error', e));
  }

  get outputDir() {
    return this.writer.dir;
  }

  /** 這句譯文的輸出語言：來源已是目標語言就翻成備援語言。 */
  outLang(sourceLang) {
    return sourceLang === this.targetLang ? this.fallbackLang : this.targetLang;
  }

  cpsFor(lang) {
    return this.settings.readingCps > 0 ? this.settings.readingCps : DEFAULT_CPS[lang] || DEFAULT_CPS.zh;
  }

  async start() {
    await this.session.start();
    this.startedAt = Date.now();
  }

  pushAudio(buf, chRms) {
    this.session.sendAudio(buf);
    // 每秒記錄一次送出的音量（含輸入增益後），供事後比對辨識空窗期
    this.levels ??= new LevelLogger({
      onWindow: (w) => fs.appendFile(path.join(this.writer.dir, 'audio-levels.jsonl'), JSON.stringify(w) + '\n', () => {}),
    });
    this.levels.push(buf, chRms);
  }

  _debug(kind, text) {
    const line = JSON.stringify({ t: Date.now() - this.startedAt, kind, text }) + '\n';
    fs.appendFile(path.join(this.writer.dir, 'recognition-events.jsonl'), line, () => {});
  }

  // ---------- 即時模式：連續捲動 ----------

  _emitView() {
    if (this.paged) return;
    this.emit('overlay', {
      view: {
        sentences: this.recent.map(({ id, text, translation }) => ({ id, text, translation })),
        tail: { ...this.tail },
      },
    });
  }

  _onTail(text) {
    if (this.paged) return;
    if (text !== this.tail.text) {
      // 尾巴被新句子取代時才清掉舊譯文；同一句持續成長時保留，避免畫面空白
      if (!text || !text.startsWith(this.tail.text.slice(0, 4))) {
        this.tail.translation = '';
        this.draftPrevRaw = '';
      }
      this.tail.text = text;
    }
    if (text) this.draft.update(text, this.id + 1);
    this._emitView();
  }

  _onDraft(r) {
    if (r.gen !== this.id + 1) return; // 這個尾巴已經被固定成句子了
    // 只顯示連續兩次草稿都同意、且只增不減的部分（遮蔽 + 穩定）
    this.tail.translation = stabilizeDraft(this.tail.translation, this.draftPrevRaw, r.translation);
    this.draftPrevRaw = r.translation;
    this._emitView();
  }

  // ---------- 固定句子 → 正式翻譯 ----------

  /** 依目前閱讀壓力決定要不要濃縮：0 照實、1 精簡、2 大幅精簡 */
  _conciseLevel() {
    const lang = this.targetLang;
    let level = this.meter.level(this.cpsFor(lang));
    if (this.paged) {
      const wait = this.pacer.waitMs();
      level = Math.max(level, wait > 7000 ? 2 : wait > 4000 ? 1 : 0);
    }
    return level;
  }

  _onSentence({ text, at }) {
    const entry = { id: ++this.id, t: Math.max(0, at - this.startedAt), text, lang: '', translation: '' };
    const view = { id: entry.id, text, translation: this.tail.translation || '…' };
    if (!this.paged) {
      this.recent.push(view);
      if (this.recent.length > MAX_RECENT) this.recent.shift();
      this.tail = { text: '', translation: '' };
      this.draftPrevRaw = '';
      this.draft.reset(this.id + 1);
    }

    this.chain = this.chain.then(async () => {
      const level = this._conciseLevel();
      try {
        const r = await this.translator.translate(text, { concise: level });
        entry.lang = r.lang;
        entry.translation = r.translation;
        entry.concise = level;
      } catch (e) {
        entry.error = e.message;
        this.emit('error', new Error(`翻譯失敗：${e.message}`));
      }
      const outLang = this.outLang(entry.lang);
      this.meter.record(readingUnits(entry.translation, outLang));

      if (this.paged) {
        if (entry.translation) {
          this.pacer.enqueue({ id: entry.id, orig: text, lang: outLang, translation: entry.translation });
        }
      } else {
        view.translation = entry.translation || view.translation.replace(/^…$/, '');
        this._emitView();
      }

      if (level > 0 && entry.translation) {
        // 字幕為了閱讀速度濃縮過；逐字稿另外保留完整譯文（背景處理，不拖慢字幕）
        this.archive = this.archive.then(async () => {
          try {
            entry.fullTranslation = (await this.translator.translate(text, { archive: true })).translation;
          } catch {
            /* 失敗時逐字稿沿用濃縮版 */
          }
          this.writer.add(entry);
          this.emit('log', entry);
        });
      } else {
        this.archive = this.archive.then(() => {
          this.writer.add(entry);
          this.emit('log', entry);
        });
      }
    });
  }

  async stop() {
    this.draft.enabled = false;
    this.session.stop();
    this.turn.flush(); // 把尚未結束的內容也送出翻譯
    await this.chain; // 等待尚在翻譯的句子
    await this.archive; // 等待寫入檔案
    this.pacer.clear();
  }
}

module.exports = { Pipeline };
