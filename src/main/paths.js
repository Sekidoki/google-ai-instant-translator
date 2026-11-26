'use strict';
const path = require('node:path');

const APP_FOLDER = 'AI Instant Translator';

/**
 * 決定輸出檔的根資料夾（不依賴 Electron，方便測試）：
 *  1. 使用者在設定中指定的資料夾（開發與打包版皆適用）
 *  2. 打包版預設：文件資料夾下的「AI Instant Translator」
 *  3. 開發階段預設：本專案的 outputs 資料夾
 */
function resolveOutputBase({ isPackaged, appPath, documentsPath, custom }) {
  const chosen = String(custom || '').trim();
  if (chosen) return path.resolve(chosen);
  return isPackaged ? path.join(documentsPath, APP_FOLDER) : path.join(appPath, 'outputs');
}

module.exports = { resolveOutputBase, APP_FOLDER };
