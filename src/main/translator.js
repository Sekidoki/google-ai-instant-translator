'use strict';
const { GoogleGenAI, Type } = require('@google/genai');
const { TRANSLATE_MODEL } = require('./models');

const LANG_NAME = {
  zh: 'Traditional Chinese as used in Taiwan (zh-Hant-TW; use Taiwanese terminology, never Simplified characters)',
  en: 'English',
  ja: 'Japanese',
};
const LANGS = Object.keys(LANG_NAME);

/**
 * 翻譯方向由程式規則決定，而非讓模型自行猜測：
 * 發言語言 ≠ targetLang → 翻成 targetLang；發言語言 = targetLang → 翻成 fallbackLang。
 */
function buildSystemPrompt({ targetLang = 'zh', fallbackLang = 'en', glossary = [] } = {}) {
  if (!LANGS.includes(targetLang)) targetLang = 'zh';
  if (!LANGS.includes(fallbackLang) || fallbackLang === targetLang) fallbackLang = targetLang === 'en' ? 'zh' : 'en';
  const lines = [
    'You are a live-event subtitle translator. Translate one spoken sentence at a time.',
    'First detect the source language and set "lang" to one of: zh, en, ja, other.',
    `Routing rules: if lang is "${targetLang}", translate into ${LANG_NAME[fallbackLang]}. Otherwise translate into ${LANG_NAME[targetLang]}.`,
    'Output only the translation in "translation": no notes, no quotes, no explanations. Keep it concise and natural for on-screen subtitles.',
    'The input is raw speech recognition output; silently fix obvious recognition slips only if the meaning is clear.',
    'Earlier sentences are provided as context only; do not translate or repeat them.',
  ];
  const multi = glossary.filter((g) => g.forms && g.forms.length > 2);
  const withTarget = glossary.filter((g) => g.target && !(g.forms && g.forms.length > 2));
  const noTranslate = glossary.filter((g) => !g.target);
  if (multi.length) {
    lines.push(
      'Multilingual glossary (each entry lists the same term in different languages; whichever form appears in the input, write the form of the output language): '
      + multi.map((g) => g.forms.join(' = ')).join('; '),
    );
  }
  if (withTarget.length) {
    lines.push('Glossary (use these exact renderings): ' + withTarget.map((g) => `${g.term} => ${g.target}`).join('; '));
  }
  if (noTranslate.length) {
    lines.push('Keep these terms exactly as written: ' + noTranslate.map((g) => g.term).join(', '));
  }
  return lines.join('\n');
}

/** 容錯解析模型回傳的 JSON。 */
function parseResult(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    const obj = JSON.parse(cleaned);
    if (typeof obj.translation === 'string') {
      return { lang: String(obj.lang || 'other').toLowerCase(), translation: obj.translation.trim() };
    }
  } catch {
    /* fallthrough */
  }
  return null;
}

/** 說話速度超過觀眾閱讀速度時，請模型濃縮譯文（業界即時字幕的做法：刪贅詞、保留重點）。 */
function conciseNote(level) {
  const pct = level >= 2 ? '60%' : '75%';
  return (
    `Reading-speed constraint: the audience reads slowly, so make the subtitle shorter, about ${pct} of a literal translation. ` +
    "Drop filler words, repetitions, hedges and redundant phrases; keep every key fact, name, number and the speaker's intent. " +
    'Never add information that was not said.'
  );
}

class Translator {
  constructor({ apiKey, targetLang, fallbackLang, glossary }) {
    this.ai = new GoogleGenAI({ apiKey });
    this.systemInstruction = buildSystemPrompt({ targetLang, fallbackLang, glossary });
    this.context = []; // 最近幾句原文
  }

  /**
   * @param {object} opts
   *   draft：句子尚未講完的暫時翻譯，不寫入上下文、不重試，也不要求模型猜測後半句
   *   previous：上一版草稿譯文，用來穩定用字
   *   concise：0 照實翻譯；1 精簡約 25%；2 大幅精簡約 40%（說話速度超過閱讀速度時使用）
   *   archive：只為存檔再翻一次完整版，不影響上下文
   */
  async translate(text, { draft = false, previous = '', concise = 0, archive = false } = {}) {
    // 草稿：偏向（biasing）已顯示過的譯文，減少畫面上來回改字（做法參考 Google Translate 即時轉錄）
    const bias = previous
      ? `\nYour previous draft translation was: ${previous}\nKeep its wording unchanged wherever it is still correct; only extend or fix what the new words require.`
      : '';
    const contents = draft
      ? `The text below is still being spoken and may be incomplete. Translate only what is there, naturally; do not guess or complete the rest.${bias}\n\n${text}`
      : (this.context.length ? `Context (earlier sentences):\n${this.context.join('\n')}\n\n` : '') +
        (concise ? conciseNote(concise) + '\n\n' : '') +
        `Translate this sentence:\n${text}`;
    let lastErr;
    for (let attempt = 0; attempt < (draft ? 1 : 2); attempt++) {
      try {
        const res = await this.ai.models.generateContent({
          model: TRANSLATE_MODEL,
          contents,
          config: {
            systemInstruction: this.systemInstruction,
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: { lang: { type: Type.STRING }, translation: { type: Type.STRING } },
              required: ['lang', 'translation'],
            },
          },
        });
        const parsed = parseResult(res.text);
        if (parsed) {
          if (!draft && !archive) {
            this.context.push(text);
            if (this.context.length > 3) this.context.shift();
          }
          return parsed;
        }
        lastErr = new Error('翻譯回應格式無法解析');
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }
}

module.exports = { Translator, buildSystemPrompt, parseResult, conciseNote, LANGS };
