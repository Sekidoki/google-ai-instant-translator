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

/**
 * 術語表資料夾（獨立於輸出資料夾，避免被「輸出位置」設定帶走）：
 *  使用者指定的資料夾優先；否則
 *  打包版：文件資料夾下的「AI Instant Translator/glossaries」；開發階段：專案的 glossaries 資料夾。
 */
function resolveGlossaryDir({ isPackaged, appPath, documentsPath, custom }) {
  const chosen = String(custom || '').trim();
  if (chosen) return path.resolve(chosen);
  return isPackaged ? path.join(documentsPath, APP_FOLDER, 'glossaries') : path.join(appPath, 'glossaries');
}

module.exports = { resolveOutputBase, resolveGlossaryDir, APP_FOLDER };
