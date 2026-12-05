'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  apiKeyEnc: null, // safeStorage 加密後的 base64
  micId: '',
  micAutoGain: true, // 瀏覽器自動增益（講者音量忽大忽小、離麥克風遠時較穩）
  micNoiseSuppress: true, // 瀏覽器降噪（壓低持續的底噪）
  micDynamicGain: true, // 動態增益：小聲時自動放大（在程式內處理，與瀏覽器自動增益獨立）
  micGain: 0, // 輸入增益（dB，0–30）；講者離麥克風遠、音量偏小時調高
  displayId: null,
  targetLang: 'zh', // 譯文語言：zh（臺灣正體）/ en / ja
  fallbackLang: 'en', // 發言本身已是 targetLang 時，改翻成此語言
  languageHints: [], // 例如 ['ja-JP','en-US']；空陣列＝自動偵測
  glossary: '', // 舊版單一術語表（啟動時會搬進術語表資料夾後清空）
  glossaryDir: '', // 自訂術語表資料夾；空字串＝預設位置
  glossaryOrder: [], // 術語表優先順序（檔名清單；靠前者優先）
  glossaryOff: [], // 停用的術語表（檔名清單）；資料夾內新增的檔案預設啟用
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
      // 「英文=中文=日文」：以 = 分隔的各語言寫法；超過兩個時另存於 forms。
      const parts = l.split('=').map((s) => s.trim());
      const term = parts[0];
      const rest = parts.slice(1).filter(Boolean);
      const e = { term, target: rest[0] || '' };
      if (rest.length > 1) e.forms = [term, ...rest];
      return e;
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
