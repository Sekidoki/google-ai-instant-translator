# AGENTS.md

跨平臺（Windows / macOS / Linux）Electron 桌面程式：麥克風 → Gemini Live 辨識 → Gemini 翻譯 → 簡報上的字幕 overlay，並輸出逐字稿與譯文。

## 指令

```bash
npm install
npm start            # 啟動程式
npm test             # 單元測試（node --test）
npm run check:api    # 驗證 Google API 設定（需 GEMINI_API_KEY）
npm run dist         # 打包目前平臺的安裝檔
```

## 規則

- 語言：文件與介面使用臺灣正體中文。程式註解沿用現有風格。
- 跨平臺：不寫 `.bat`／`.sh`；路徑用 `node:path`；不加入需要原生編譯的相依套件。
- 金鑰：只在主程序使用，不傳給渲染程序，不寫進日誌，不提交 `.env`。
- 核心模組（`src/main` 內不含 `main.js`）不得 `require('electron')`，以便直接用 Node 測試。
- 模型代碼只放在 `src/main/models.js`。改動前請對照官方文件，不要憑記憶。
- 新增行為時補上 `test/` 內的測試；`npm test` 必須在三個平臺通過。

## 需要時再讀

| 主題 | 文件 |
|---|---|
| 架構、模組、翻譯路由、換線、已知限制 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Google API 金鑰、抵免額、支出上限、疑難排解 | [docs/GOOGLE_API_SETUP.md](docs/GOOGLE_API_SETUP.md) |
| 使用方式、快捷鍵、平臺注意事項 | [README.md](README.md) |
| 最初的方案研究與費用估算（部分資訊未驗證） | [docs/research-background.md](docs/research-background.md) |
