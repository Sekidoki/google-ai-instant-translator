'use strict';

// 模型代碼已對照 https://ai.google.dev/gemini-api/docs/live-api/live-transcribe 確認。
module.exports = {
  TRANSCRIBE_MODEL: process.env.TRANSLATOR_TRANSCRIBE_MODEL || 'gemini-3.5-transcribe-live',
  TRANSLATE_MODEL: process.env.TRANSLATOR_TRANSLATE_MODEL || 'gemini-3.5-flash-lite',
  // Live 工作階段上限約 10 分鐘，需主動換線。
  ROTATE_SOFT_MS: 8 * 60 * 1000, // 超過此時間後，在下一句結束時換線
  ROTATE_HARD_MS: 9.5 * 60 * 1000, // 超過此時間強制換線
};
