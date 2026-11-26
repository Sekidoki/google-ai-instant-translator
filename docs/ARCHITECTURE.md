# 架構說明

## 資料流

```
麥克風 → 控制視窗（getUserMedia + AudioWorklet，16 kHz / 16-bit PCM，每塊 100 ms）
   → IPC 'audio:chunk' → 主程序 Pipeline
        ├─ TranscribeSession：Gemini Live（gemini-3.5-transcribe-live）
        │     interim（暫時結果）／ final（確定句）
        ├─ TurnSegmenter：把持續成長的辨識文字切成句子（標點／停頓／長度）
        ├─ Translator：gemini-3.5-flash-lite，每句一次呼叫，回傳 {lang, translation}
        ├─ TranscriptWriter：寫入逐字稿、譯文、SRT、JSONL
        └─ IPC 'overlay:state' → Overlay 視窗（透明、置頂、滑鼠穿透）
```

API 金鑰只存在主程序。渲染程序以 `contextIsolation` + `sandbox` 執行，只透過 `src/preload/preload.js` 暴露的 `window.api` 溝通。

## 模組

| 路徑 | 責任 |
|---|---|
| `src/main/main.js` | 視窗、快捷鍵、IPC、金鑰加密（`safeStorage`）、麥克風權限 |
| `src/main/pipeline.js` | 串接辨識 → 翻譯 → 輸出；用 promise chain 保證譯文依序完成與寫檔 |
| `src/main/session.js` | Live 連線；斷線重連（指數退避，最長 10 秒）；約 10 分鐘上限前換線 |
| `src/main/pacing.js` | 閱讀速度、分頁、停留時間、濃縮壓力、分頁排程 |
| `src/main/stability.js` | 即時模式草稿譯文的穩定化（遮蔽、只增不減） |
| `src/main/draft.js` | 尾巴（未固定部分）即時翻譯的節流與過期處理 |
| `src/main/segmenter.js` | 在我們這一側把累積的辨識文字切成句子 |
| `src/main/translator.js` | 翻譯 prompt、路由規則、JSON 回應解析、最近 3 句上下文 |
| `src/main/transcript.js` | 輸出檔案與 SRT 時間格式 |
| `src/main/settings.js` | 設定預設值、持久化、術語表解析 |
| `src/main/glossary.js` | 術語表合併（已啟用者；重複詞以上方為準）、txt／csv／tsv 匯入（CSV 依分類欄拆分）、CSV 匯出 |
| `src/main/glossary-store.js` | 術語表資料夾：一份一個 .txt（首行 `# 分類: …`），讀寫、改名、刪除（進資源回收筒）；啟用與順序存在設定檔 |
| `src/main/models.js` | 模型代碼（可用環境變數覆寫）與換線時間 |
| `src/main/env.js` | 極簡 `.env` 解析 |
| `src/renderer/control.*` | 控制視窗與麥克風擷取 |
| `src/renderer/overlay.*` | 字幕 overlay |
| `scripts/check-api.js` | API 設定驗證 |

核心模組（`session`、`translator`、`transcript`、`settings`、`env`）不依賴 Electron，可直接用 Node 測試。

## 翻譯路由

方向由程式規則決定，不讓模型猜：

- 設定 `targetLang`（zh / en / ja，預設 zh＝臺灣正體中文）與 `fallbackLang`（預設 en）。
- 模型先判斷來源語言 `lang`（zh / en / ja / other）。
- `lang ≠ targetLang` → 翻成 `targetLang`；`lang = targetLang` → 翻成 `fallbackLang`。
- 兩者相同或無效時，自動修正為合理組合。
- 語言設定在**按下「開始」時**讀取，執行中修改要下次開始才生效。

## 切句與字幕顯示

### 為什麼不用辨識器的 final

實測（連續講話）發現：`inputTranscription`（final）只在語音停頓時才出現，第一個 final 在講了 67 秒後才到；期間只有不斷累積變長的 `interimInputTranscription`。所以 final **不能當句子邊界**。

### 在我們這一側切句（`src/main/segmenter.js` 的 `TurnSegmenter`）

每次收到「這一輪累積到目前的完整文字」：

1. 句末標點（。！？!?… 與後面有空白的 `.`）之後還有字 → 該句已封閉，立即固定（commit）。
2. 句末標點在最尾端 → 等 0.7 秒沒有變動才固定，避免辨識器還在補字。
3. 沒有標點但 1.8 秒沒有新字 → 視為停頓，固定。
4. 尚未結束的尾巴超過 80 字 → 在最後一個逗號或空白處切開。
5. 收到 final 或停止時 → 固定全部剩餘內容。若辨識器下一輪沿用累積文字，已送出的前綴不會重複送出。

固定下來的句子才會送去正式翻譯並寫檔；還沒固定的部分叫「尾巴」，畫面上以較淡的樣式顯示。

### 翻譯

- **正式翻譯**：每個固定句一次呼叫，依序完成並寫檔，附最近 3 句上下文。
- **即時翻譯（草稿）**：只翻「尾巴」，由 `src/main/draft.js` 節流（同時一個請求、至少間隔 0.8 秒、至少 6 字、過期結果丟棄）。因為只翻尾巴，句子再長成本也不會越滾越大。
- **偏向（biasing）**：草稿翻譯會帶上一版草稿譯文，要求模型沿用仍正確的用字，減少來回改字。做法參考 Google Translate 即時轉錄。
- 句子固定時，若尾巴已有草稿譯文，先沿用它頂著，正式譯文完成後就地替換，畫面不會出現空洞；沒有草稿時暫時顯示「…」。

### 兩種顯示模式（`displayMode`）

**分頁模式（預設）**：譯文一頁一頁整塊出現，不捲動。

- 一頁最多約兩行（中日文 36 閱讀單位、英文 80 字元），優先在句末、其次在逗號或空白處斷開；原文顯示整句，跨頁時維持不動。
- **每頁停留時間 = 字數 ÷ 閱讀速度**，最短 1.5 秒、最長 7 秒。預設閱讀速度：中文 7、日文 5（未驗證的保守值）、英文 15 字／秒；可在設定覆寫（`readingCps`）。
- 後面的頁排隊等前一頁停留完。
- 排隊等待超過 10 秒就丟掉最舊的頁（逐字稿檔案仍完整），避免字幕越落越後。
- 此模式不顯示尾巴，也不做草稿翻譯，省下 API 呼叫。

**即時模式**：連續捲動，可看到翻譯過程。

- 上方原文、下方譯文，靠下對齊，新字在最下方，舊字往上捲出並淡出；字級固定。
- 已固定的句子與尾巴連成同一段文字，尾巴較淡（不斜體、不縮小）。
- **穩定化**（`src/main/stability.js`）：草稿譯文只顯示「連續兩次草稿都同意」的前綴（遮蔽最容易變動的結尾），已顯示的字只增不減、不改寫；矛盾時維持原樣，等句子固定後由正式譯文就地替換。
- **平滑捲動**：內容變高時，舊內容緩緩上移，不瞬間跳動；尊重系統的「減少動態效果」設定。
- 草稿翻譯只翻「尾巴」，節流且附上一版譯文要求沿用用字（偏向）。

兩種模式共用：靜默超過 `hideAfterSec` 秒（分頁模式從最後一頁停留結束起算）字幕隱藏；再開口時不會重現舊句。視窗高度建議 200px 以上。

### 閱讀速度控制與濃縮

說話速度超過觀眾閱讀速度時（`src/main/pacing.js`）：

1. `RateMeter` 統計最近 15 秒「需要被閱讀」的單位數。超過閱讀速度的 1.1 倍 → 等級 1（精簡約 25%）；超過 1.5 倍 → 等級 2（精簡約 40%）。分頁模式另外參考排隊等待時間（超過 4 秒為等級 1、超過 7 秒為等級 2）。
2. 翻譯時加上濃縮指示：刪贅詞、重複、語助詞；保留所有重點、人名、數字；禁止加入沒說過的內容。這是即時字幕員常用的濃縮做法。
3. 濃縮過的句子，會在背景另外翻一份**完整譯文**，寫入 `translation.txt` 與 `bilingual.md`；字幕與 `subtitles.srt` 使用濃縮版。`session.jsonl` 含 `concise`（等級）與 `fullTranslation`。

### 辨識事件記錄

每次執行都會在輸出資料夾寫入 `recognition-events.jsonl`（每個 interim／final 與時間），用來確認 Live API 的實際行為、調整切句參數。

### 業界做法（設計依據）

- Google Translate 即時轉錄以「重新翻譯 + 遮蔽 + 偏向」降低改字：遮蔽是句子未結束前不顯示譯文最容易變動的結尾，偏向是讓新譯文貼近已顯示的版本。見 [Stabilizing Live Speech Translation in Google Translate](https://research.google/blog/stabilizing-live-speech-translation-in-google-translate/)。目前我們實作了偏向，尚未實作遮蔽（使用者希望看到翻譯過程）。
- 部分結果的穩定度與延遲互為取捨：Azure 以「穩定部分結果門檻」讓詞被多次確認後才輸出，值越高閃爍越少、延遲越大。見 [Captioning with speech to text](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/captioning-concepts)。Gemini Live 沒有對應參數，所以由我們的切句與固定機制處理。
- Google AR 的 [CHI 2023 研究](https://blog.research.google/2023/08/modeling-and-improving-text-stability.html)（123 位受試者）：用「詞元對齊、語意合併、平滑動畫」穩定即時字幕；觀眾偏好已顯示的字幕保持穩定，而不是每次都最新；已顯示內容的中段若更新會造成版面跳動，除非影響理解否則不改。
- [MeetDot](https://arxiv.org/html/2109.09577)：重新翻譯會讓字幕頻繁覆寫，以解碼時貼近上一版輸出，並以逐像素平滑捲動降低閱讀負擔。
- 閱讀速度：Netflix 臺灣正體中文成人節目上限 9 字／秒、兒童 7 字／秒，每行 16 字（[規範](https://backlothelp.netflix.com/hc/en-us/articles/215994807)）；英文 20／17 字元／秒、每行 42 字元（[規範](https://backlothelp.netflix.com/hc/en-us/articles/217350977)）；單則字幕最長 7 秒。Ofcom 準則建議預錄字幕不超過每分鐘 160 至 180 字，直播只要求留意（[Ofcom](https://www.ofcom.org.uk/tv-radio-and-on-demand/accessibility/subtitling)）。
- 濃縮：業界即時字幕員以編輯濃縮讓字幕跟上語速；觀眾較少抱怨速度，較常抱怨編輯不當（[Romero-Fresco 對 Ofcom 的意見](https://www.ofcom.org.uk/siteassets/resources/documents/consultations/uncategorised/8038-subtitling/responses/romero-fresco_mr.pdf)）。所以本程式只在落後時才濃縮，並保留完整譯文。
- 分頁與滾動：沒有找到直接比較的可靠研究。一份業界意見認為整塊字幕比滾動字幕能讓觀眾處理更多字；2024 年的使用者研究兩者各有適用情境（[ACM 2024](https://dl.acm.org/doi/full/10.1145/3613904.3641988)）。所以兩種模式都提供。

## Live 工作階段換線

單一 Live 工作階段約 10 分鐘上限（`models.js`）：

1. 滿 8 分鐘後，等下一個 `final` 句結束就換線。
2. 滿 9.5 分鐘仍未換線，強制換線。
3. 先建立新連線並切換音訊，再通知舊連線結束並於 3 秒後關閉。
4. 斷線時音訊暫存於佇列（最多約 10 秒），重連後補送。

## Overlay 視窗

- `transparent`、`frameless`、`alwaysOnTop('screen-saver')`、`visibleOnFullScreen`、`focusable: false`。
- 預設 `setIgnoreMouseEvents(true)`，不干擾簡報。
- 編輯模式（`Ctrl/Cmd+Alt+E`）暫時開啟滑鼠與焦點，可拖曳與縮放；結束時儲存位置。

## 輸出檔案

每次「開始」在輸出根資料夾下建立 `<yyyymmdd-hhmmss>/`。根資料夾由 `src/main/paths.js` 的 `resolveOutputBase` 決定：使用者指定的資料夾 > 打包版預設的「文件/AI Instant Translator」> 開發階段的專案 `outputs/`。開啟資料夾的 IPC 只接受「本次場次」或「根資料夾」，不接受渲染程序傳來的任意路徑。檔案：`transcript.txt`、`translation.txt`、`bilingual.md`、`subtitles.srt`、`session.jsonl`。SRT 結束時間為估算值（依字數 1.5 至 7 秒），不是實際語音長度。

## 已知假設與限制

- `interimInputTranscription` 被視為「這一輪累積到目前的完整文字」。實測連續講話時文字持續變長，符合此假設；若辨識器修改已固定的部分，已送出的句子無法收回。
- 目前使用 `VERBATIM` 模式（每個 `final` 為增量）。`SMART` 模式會回傳整場累積文字，需改成取代式處理，尚未支援。
- 換線瞬間可能有短暫延遲或漏字。
- 日文閱讀速度預設值 5 字／秒沒有官方依據；濃縮的 75%／60% 目標與觸發門檻（1.1 倍、1.5 倍）是經驗值，需實測調整。
- 備援方案（本機 WhisperLiveKit）尚未實作。
