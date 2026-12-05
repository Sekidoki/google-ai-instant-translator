# AI Instant Translator

簡報時在螢幕上疊加即時雙語字幕的桌面程式。麥克風收音後，由 Google Gemini 做即時辨識與翻譯，並同時輸出逐字稿與譯文檔案。支援 **Windows、macOS、Linux**。

- 辨識：`gemini-3.5-transcribe-live`（自動偵測語言）
- 翻譯：`gemini-3.5-flash-lite`
- 翻譯方向：中、英、日三語互翻。你指定「翻譯成」哪個語言（預設臺灣正體中文）；當發言本身已是該語言時，改翻成你指定的第二語言（預設 English）。語言設定在按下「開始」時生效。

## 快速開始

需要 Node.js 22.12 以上。

```bash
npm install
npm start
```

首次使用請先依 [docs/GOOGLE_API_SETUP.md](docs/GOOGLE_API_SETUP.md) 取得並設定 API 金鑰，再執行 `npm run check:api` 驗證。

## 顯示模式與閱讀速度

- **分頁模式（預設）**：譯文一頁一頁整塊出現，每頁停留時間依字數與「閱讀速度上限」計算（中文預設 7 字／秒），較好讀，適合閱讀較慢的觀眾。
- **即時捲動模式**：邊講邊出現，可看到翻譯過程；草稿譯文只顯示穩定的部分，並以平滑捲動減少跳動。
- 講得比閱讀速度快時，程式會自動請模型精簡譯文，並在背景另外保留完整譯文存檔（`translation.txt`）。落後太多時會跳過較舊的字幕，逐字稿仍完整。
- 兩種模式都可在控制視窗切換，並調整閱讀速度上限。

## 簡報時怎麼用

1. 在控制視窗選麥克風與字幕要顯示的螢幕，按「開始」。
   講者離麥克風較遠、音量條跳動很小時，調高「輸入增益」（0–30 dB，執行中也可即時調整），直到說話時音量條約在中段。
2. 字幕是透明、置頂、**滑鼠穿透**的 overlay，不會搶走簡報軟體的焦點，也能蓋在全螢幕簡報上。
3. 按 `Ctrl/Cmd+Alt+E` 進入編輯模式，拖曳調整位置、拖邊緣調整大小，再按一次結束。

| 快捷鍵 | 功能 |
|---|---|
| `Ctrl/Cmd+Alt+S` | 開始／停止 |
| `Ctrl/Cmd+Alt+O` | 顯示／隱藏字幕 |
| `Ctrl/Cmd+Alt+E` | 調整字幕位置與大小 |

## 逐字稿與譯文輸出

每次按「開始」會建立一個以日期時間命名的資料夾。根資料夾的規則：

- **開發階段**（`npm start`）：專案的 `outputs/`（已被 `.gitignore` 排除，不會進版控）。
- **打包後的程式**：預設為「文件」目錄下的 `AI Instant Translator/`。
- **自行指定**：在控制視窗的「輸出資料夾」按「選擇…」，開發與打包版皆適用；按「預設」可恢復。

資料夾內的檔案：

| 檔案 | 內容 |
|---|---|
| `transcript.txt` | 原文逐字稿（含時間） |
| `translation.txt` | 譯文 |
| `bilingual.md` | 原文與譯文對照 |
| `subtitles.srt` | 雙語字幕檔 |
| `session.jsonl` | 完整結構化紀錄（含偵測語言） |

## 打包成安裝檔

```bash
npm run dist     # 在哪個平臺執行，就產生該平臺的安裝檔
```

Windows 產生 NSIS 安裝程式，macOS 產生 dmg，Linux 產生 AppImage。

## 平臺注意事項

- **macOS**：首次啟動需允許麥克風。overlay 使用 `visibleOnFullScreen`，可蓋在 Keynote／PowerPoint 全螢幕上。
- **Windows**：PowerPoint 的「播放」模式若是獨佔全螢幕，字幕可能被擋住，請改用「視窗化播放」或「瀏覽者模式」並實測。
- **Linux**：透明視窗需要合成器。Wayland 對「永遠置頂」限制較多，建議使用 X11 工作階段，或用 XWayland 執行。

## 已知限制

- Live 工作階段約 10 分鐘上限，程式會在句子結束時自動換線，換線瞬間可能有短暫延遲。
- 即時模式的草稿譯文是對「尚未講完的部分」的暫時翻譯，句子固定後會被正式譯文就地替換，用字可能略有不同。
- 分頁模式字幕會比說話晚約 2 至 5 秒，這是用延遲換可讀性。
- 控制視窗（含金鑰欄位）不要共用到投影畫面。

## 開發

```bash
npm test             # 單元測試（Windows、macOS、Linux 皆由 CI 執行）
npm run check:api    # 驗證 API 設定
```

架構說明見 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
