#!/usr/bin/env node
'use strict';
// 驗證 Google API 設定：金鑰 → 翻譯模型 → Live 逐字辨識連線。
// 用法：npm run check:api   （金鑰來自環境變數 GEMINI_API_KEY 或專案根目錄 .env）
const path = require('node:path');
const { loadDotEnv } = require('../src/main/env');
loadDotEnv(path.join(__dirname, '..', '.env'));

const { TranscribeSession } = require('../src/main/session');
const { Translator } = require('../src/main/translator');
const { TRANSCRIBE_MODEL, TRANSLATE_MODEL } = require('../src/main/models');

const key = process.env.GEMINI_API_KEY;
const ok = (m) => console.log('  ✔', m);
const bad = (m) => console.log('  ✘', m);

async function main() {
  console.log('檢查 Google Gemini API 設定');
  if (!key) {
    bad('找不到 GEMINI_API_KEY（請設定環境變數或建立 .env）');
    process.exit(1);
  }
  ok(`已讀到金鑰（長度 ${key.length}，已隱藏內容）`);
  let failed = false;

  console.log(`\n[1/2] 翻譯模型 ${TRANSLATE_MODEL}`);
  try {
    const t = new Translator({ apiKey: key, targetLang: 'zh', fallbackLang: 'en', glossary: [] });
    for (const s of ['今天的活動由維基媒體社群舉辦。', 'The meeting starts at nine.', '資料はこちらから入手できます。']) {
      const r = await t.translate(s);
      ok(`[${r.lang}] ${s} → ${r.translation}`);
    }
  } catch (e) {
    failed = true;
    bad(e.message);
  }

  console.log(`\n[2/2] Live 逐字辨識 ${TRANSCRIBE_MODEL}`);
  try {
    const s = new TranscribeSession({ apiKey: key });
    s.on('error', (e) => bad(e.message));
    await s.start();
    ok('Live 連線成功');
    // 送 1 秒靜音，確認串流通道可用
    for (let i = 0; i < 10; i++) s.sendAudio(Buffer.alloc(3200));
    await new Promise((r) => setTimeout(r, 1500));
    s.stop();
    ok('音訊串流送出正常');
  } catch (e) {
    failed = true;
    bad(e.message);
  }

  console.log(failed ? '\n有項目失敗，請對照 docs/GOOGLE_API_SETUP.md 的疑難排解。' : '\n全部通過。');
  process.exit(failed ? 1 : 0);
}

main();
