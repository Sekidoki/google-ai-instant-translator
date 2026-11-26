'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  apiKeyEnc: null, // safeStorage 加密後的 base64
  micId: '',
  displayId: null,
  targetLang: 'zh', // 譯文語言：zh（臺灣正體）/ en / ja
  fallbackLang: 'en', // 發言本身已是 targetLang 時，改翻成此語言
  languageHints: [], // 例如 ['ja-JP','en-US']；空陣列＝自動偵測
  glossary: '', // 每行一個：「詞」或「詞=譯文」
  showOriginal: true,
  showTranslation: true,
  displayMode: 'paged', // paged＝分頁（好讀）／live＝即時捲動（可看翻譯過程）
  readingCps: 0, // 閱讀速度上限（字／秒）；0＝依輸出語言自動（中 7、日 5、英 15）
  draftTranslate: true, // 句子講完前，先翻譯目前聽到的部分作為草稿
  fontSize: 36,
  opacity: 0.78,
  hideAfterSec: 8,
  overlayBounds: null,
  outputDir: '',
};

/** 將使用者輸入的術語表解析為 [{term, target}]。 */
function parseGlossary(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return i > 0
        ? { term: l.slice(0, i).trim(), target: l.slice(i + 1).trim() }
        : { term: l, target: '' };
    })
    .filter((g) => g.term);
}

function createSettingsStore(file) {
  let data = { ...DEFAULTS };
  try {
    data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    /* 第一次執行或檔案損毀：使用預設值 */
  }
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  };
  return {
    get: () => ({ ...data }),
    set(patch) {
      for (const k of Object.keys(patch)) if (k in DEFAULTS) data[k] = patch[k];
      save();
      return { ...data };
    },
  };
}

module.exports = { DEFAULTS, parseGlossary, createSettingsStore };
