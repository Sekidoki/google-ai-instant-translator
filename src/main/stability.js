'use strict';

/** 兩個字串的最長共同前綴 */
function commonPrefix(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return a.slice(0, i);
}

/**
 * 即時模式的草稿譯文穩定化（只增不減）：
 *  1. 只顯示「連續兩次草稿都同意」的前綴——最容易改變的結尾先不顯示（遮蔽，masking）。
 *  2. 已顯示的字不收回、不改寫：新草稿若與已顯示的內容矛盾，就維持原樣，等句子固定後由正式譯文替換。
 *
 * 設計依據：Google Translate 即時轉錄的遮蔽與偏向（降低改字）、
 * 以及 Google AR 的 CHI 2023 研究：觀眾偏好已顯示的字幕保持穩定，而不是追求每次都最新。
 *
 * @param {string} shown   目前畫面上已顯示的草稿譯文
 * @param {string} prevRaw 上一次收到的完整草稿譯文
 * @param {string} newRaw  這一次收到的完整草稿譯文
 */
function stabilizeDraft(shown, prevRaw, newRaw) {
  const agreed = prevRaw ? commonPrefix(prevRaw, newRaw) : '';
  if (agreed.length <= shown.length) return shown; // 沒有新的共識，或會縮短：維持原樣
  if (agreed.startsWith(shown)) return agreed; // 在已顯示內容後面延伸
  return shown; // 與已顯示內容矛盾：不改寫
}

module.exports = { commonPrefix, stabilizeDraft };
