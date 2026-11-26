'use strict';
const fs = require('node:fs');
const path = require('node:path');

const pad = (n, w = 2) => String(n).padStart(w, '0');

function srtTime(ms) {
  ms = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

function clock(ms) {
  ms = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}`;
}

/** 依字數估計字幕顯示長度，下限 1.5 秒、上限 7 秒。 */
function estimateDuration(text) {
  return Math.min(7000, Math.max(1500, [...text].length * 140));
}

function stamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/**
 * 逐字稿／譯文輸出，每場活動一個資料夾：
 *   transcript.txt   原文逐字稿（含時間）
 *   translation.txt  譯文
 *   bilingual.md     原文與譯文對照
 *   subtitles.srt    雙語字幕檔
 *   session.jsonl    完整結構化紀錄
 */
class TranscriptWriter {
  constructor(baseDir) {
    this.dir = path.join(baseDir, stamp());
    fs.mkdirSync(this.dir, { recursive: true });
    this.n = 0;
    fs.writeFileSync(path.join(this.dir, 'bilingual.md'), '# 雙語逐字稿\n\n');
  }

  _append(name, text) {
    fs.appendFileSync(path.join(this.dir, name), text, 'utf8');
  }

  /** entry: {t(ms), text, lang, translation} */
  add(entry) {
    this.n += 1;
    const tr = entry.translation || '';
    const full = entry.fullTranslation || tr; // 字幕為了閱讀速度濃縮過時，逐字稿檔案保留完整譯文
    this._append('transcript.txt', `[${clock(entry.t)}] ${entry.text}\n`);
    this._append('translation.txt', `[${clock(entry.t)}] ${full}\n`);
    this._append('bilingual.md', `**[${clock(entry.t)}]** ${entry.text}\n\n> ${full}\n\n`);
    const end = entry.t + estimateDuration(entry.text + tr);
    this._append(
      'subtitles.srt',
      `${this.n}\n${srtTime(entry.t)} --> ${srtTime(end)}\n${entry.text}\n${tr}\n\n`
    );
    this._append('session.jsonl', JSON.stringify(entry) + '\n');
  }
}

module.exports = { TranscriptWriter, srtTime, clock, estimateDuration, stamp };
