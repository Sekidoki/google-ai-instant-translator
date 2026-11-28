'use strict';
// 多術語表：每份有名稱、分類（領域）與啟用開關；執行時把「已啟用」的合併成一份。
// 純函式，不依賴 electron，方便直接用 Node 測試。
const { parseGlossary } = require('./settings');

const MAX_GLOSSARIES = 50;
const MAX_TERMS = 2000; // 合併後上限，避免提示詞過長
const TEXT_LIMIT = 200_000;

let seq = 0;
const newId = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;

/** 把任意輸入整理成合法的術語表陣列（來自設定檔或渲染程序，不信任格式）。 */
function normalizeGlossaries(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const g of list.slice(0, MAX_GLOSSARIES)) {
    if (!g || typeof g !== 'object') continue;
    let id = typeof g.id === 'string' && g.id ? g.id : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    out.push({
      id,
      name: String(g.name ?? '').slice(0, 60) || '未命名',
      category: String(g.category ?? '').slice(0, 30),
      enabled: g.enabled !== false,
      text: String(g.text ?? '').slice(0, TEXT_LIMIT),
    });
  }
  return out;
}

/** 合併已啟用的術語表為 [{term, target}]。重複詞以清單中排在前面的為準；總數有上限。 */
function mergeGlossaries(list) {
  const map = new Map();
  for (const g of normalizeGlossaries(list)) {
    if (!g.enabled) continue;
    for (const e of parseGlossary(g.text)) {
      const key = e.term.toLowerCase();
      if (!map.has(key)) map.set(key, e);
    }
  }
  return [...map.values()].slice(0, MAX_TERMS);
}

/** 解析一列 CSV（支援雙引號、逗號內含、"" 跳脫）。 */
function splitCsvLine(line, sep) {
  const cells = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { cells.push(cur); cur = ''; }
    else cur += c;
  }
  cells.push(cur);
  return cells.map((s) => s.trim());
}

const stripExt = (n) => String(n || '').replace(/^.*[\/]/, '').replace(/\.[^.]*$/, '');
const HEAD_TERM = /^(term|source|原文|術語|詞|詞彙)$/i;
const HEAD_CAT = /^(category|domain|分類|領域|類別)$/i;

/**
 * 解析匯入檔，回傳 [{name, category, text}]。
 *  .csv / .tsv：欄位「原文[, 譯文[, 分類]]」，第一列若是標題會略過。
 *               有「分類」欄時，依分類拆成多份術語表。
 *  其他（.txt 等）：每行「詞」或「詞=譯文」，整份當一份術語表。
 * 檔名（去副檔名）當作名稱。
 */
function parseImport(filename, content) {
  const name = stripExt(filename) || '匯入的術語表';
  const text = String(content ?? '').replace(/^﻿/, '').slice(0, TEXT_LIMIT * 5);
  const ext = (String(filename).match(/\.([^.\/]+)$/)?.[1] || '').toLowerCase();
  if (ext !== 'csv' && ext !== 'tsv') {
    const entries = parseGlossary(text);
    return entries.length ? [{ name, category: '', text: toText(entries) }] : [];
  }
  const sep = ext === 'tsv' ? '\t' : ',';
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => splitCsvLine(l, sep));
  if (rows.length && HEAD_TERM.test(rows[0][0] || '')) rows.shift();
  const groups = new Map();
  for (const [term, target = '', cat = ''] of rows) {
    if (!term || term.startsWith('#')) continue;
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push({ term: term.replace(/=/g, ' '), target: target.replace(/[\r\n]/g, ' ') });
  }
  const multi = groups.size > 1 || (groups.size === 1 && !groups.has(''));
  return [...groups].map(([cat, entries]) => ({
    name: multi && cat ? `${name}・${cat}` : name,
    category: cat,
    text: toText(entries),
  }));
}

function toText(entries) {
  return entries.map((e) => (e.forms ? e.forms.join('=') : e.target ? `${e.term}=${e.target}` : e.term)).join('\n');
}

/** 匯出成 CSV（原文,譯文,分類），可再匯入。 */
function exportCsv(list) {
  const q = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = ['原文,譯文,分類'];
  for (const g of normalizeGlossaries(list)) {
    for (const e of parseGlossary(g.text)) lines.push([e.term, e.forms ? e.forms.slice(1).join('=') : e.target, g.category].map(q).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

module.exports = { normalizeGlossaries, mergeGlossaries, parseImport, exportCsv, newId };
