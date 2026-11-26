'use strict';
// 術語表資料夾：一份術語表＝資料夾內一個 .txt 檔，可直接用任何編輯器維護、備份、版本控制。
// 檔案格式（第一行的分類註解可省略）：
//   # 分類: 醫療
//   心肌梗塞=myocardial infarction
//   ECG
// 啟用狀態與優先順序屬於個人偏好，存在設定檔，不寫進術語表檔案。
// 不依賴 electron，方便直接用 Node 測試。
const fs = require('node:fs');
const path = require('node:path');

const EXT = '.txt';
const MAX_FILE = 2_000_000;
const CAT_RE = /^#\s*(?:分類|領域|category)\s*[:：]\s*(.*)$/i;
// Windows 不允許的字元與保留名稱，跨平臺一律避開
const BAD_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeName(name) {
  let n = String(name ?? '').replace(BAD_CHARS, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '');
  n = [...n].slice(0, 60).join('');
  if (!n || n === '.' || n === '..' || RESERVED.test(n)) n = `術語表${n ? ' ' + n : ''}`.trim();
  return n;
}

/** id 就是檔名；只接受資料夾內的 .txt 純檔名，擋掉路徑穿越。 */
function validId(id) {
  return typeof id === 'string' && id.endsWith(EXT) && path.basename(id) === id && !id.startsWith('.') && id === sanitizeName(id.slice(0, -EXT.length)) + EXT;
}

function parseFile(id, content) {
  let text = String(content).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  let category = '';
  const lines = text.split('\n');
  const k = lines.findIndex((l) => CAT_RE.test(l.trim()));
  if (k >= 0 && lines.slice(0, k).every((l) => !l.trim() || l.trim().startsWith('#'))) {
    category = lines[k].trim().match(CAT_RE)[1].trim();
    lines.splice(k, 1);
    text = lines.join('\n');
  }
  return { id, name: id.slice(0, -EXT.length), category, text: text.replace(/^\n+/, '') };
}

function serialize({ category, text }) {
  const body = String(text ?? '').replace(/\r\n?/g, '\n');
  const cat = String(category ?? '').replace(/[\r\n]/g, ' ').trim();
  return (cat ? `# 分類: ${cat}\n` : '') + body.replace(/\n*$/, '\n');
}

function createGlossaryStore(dir) {
  const ensure = () => fs.mkdirSync(dir, { recursive: true });
  const file = (id) => path.join(dir, id);

  function unique(base, except) {
    let id = base + EXT;
    for (let i = 2; fs.existsSync(file(id)) && id !== except; i++) id = `${base} ${i}${EXT}`;
    return id;
  }

  return {
    dir,
    list() {
      ensure();
      const out = [];
      for (const f of fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'zh-Hant'))) {
        if (!validId(f)) continue; // 只讀合法檔名的 .txt；其他檔案忽略
        try {
          const p = file(f);
          if (!fs.statSync(p).isFile() || fs.statSync(p).size > MAX_FILE) continue;
          out.push(parseFile(f, fs.readFileSync(p, 'utf8')));
        } catch {
          /* 讀不到的檔案略過 */
        }
      }
      return out;
    },
    /** 新增（無 id）或更新；名稱改變時會改檔名。回傳存好的項目。 */
    save({ id, name, category, text }) {
      ensure();
      const base = sanitizeName(name || (id ? id.slice(0, -EXT.length) : '未命名'));
      let target;
      if (id && validId(id) && fs.existsSync(file(id))) {
        target = base + EXT === id ? id : unique(base, null);
        if (target !== id) fs.renameSync(file(id), file(target));
      } else {
        target = unique(base, null);
      }
      fs.writeFileSync(file(target), serialize({ category, text }));
      return parseFile(target, fs.readFileSync(file(target), 'utf8'));
    },
    /** 刪除；trash 可注入（例如 electron 的 shell.trashItem，放進資源回收筒才能復原）。 */
    async remove(id, trash) {
      if (!validId(id) || !fs.existsSync(file(id))) return false;
      if (trash) await trash(file(id));
      else fs.rmSync(file(id));
      return true;
    },
  };
}

/** 套用個人偏好（優先順序、停用清單），得到可交給 mergeGlossaries 的陣列。 */
function applyState(entries, { order = [], off = [] } = {}) {
  const rank = new Map((Array.isArray(order) ? order : []).map((id, i) => [id, i]));
  const disabled = new Set(Array.isArray(off) ? off : []);
  return entries
    .map((e, i) => ({ e, r: rank.has(e.id) ? rank.get(e.id) : rank.size + i }))
    .sort((a, b) => a.r - b.r)
    .map(({ e }) => ({ ...e, enabled: !disabled.has(e.id) }));
}

module.exports = { createGlossaryStore, applyState, sanitizeName, validId, parseFile, serialize };
