# Google API 串接設定流程

本文件說明如何取得 Gemini API 金鑰、讓 Google AI Pro 的每月抵免額能被使用、設定支出上限，並在 Windows、macOS、Linux 上讓本程式讀到金鑰。

程式用到兩個模型（代碼已對照 [官方文件](https://ai.google.dev/gemini-api/docs/live-api/live-transcribe) 確認）：

| 用途 | 模型代碼 |
|---|---|
| 即時語音辨識（Live API） | `gemini-3.5-transcribe-live` |
| 逐句翻譯 | `gemini-3.5-flash-lite` |

> 價格、抵免額規則和模型名稱會變動。以下數字僅供參考，請以 Google 官方頁面為準。

---

## 步驟 1：確認抵免額

1. 用訂閱 Google AI Pro 的帳號登入 [Google Cloud Console](https://console.cloud.google.com/billing)。
2. 進入「帳單」，選擇你的帳單帳戶，再開啟「抵免額」。
3. 確認：
   - **幣別**：金額若是 NT$，代表已依匯率換算，每月約等於 US$10。
   - **每筆到期日**：每筆自核發日起 12 個月到期。
   - **適用服務**：是否包含 Gemini API。

## 步驟 2：建立專案並連結帳單帳戶

1. 在 Cloud Console 上方的專案選單選「新增專案」，名稱例如 `ai-instant-translator`。
2. 進入該專案的「帳單」，**連結步驟 1 中有抵免額的帳單帳戶**。
3. 抵免額只會套用在連結到該帳單帳戶的專案。若 API 金鑰屬於別的專案，呼叫不會扣用抵免額。

## 步驟 3：取得 API 金鑰

1. 開啟 [Google AI Studio](https://aistudio.google.com/apikey)。
2. 選「建立 API 金鑰」，**選擇步驟 2 的專案**（用「匯入專案」功能把 Cloud 專案帶進 AI Studio）。
3. 複製金鑰。它等同密碼，不要貼到聊天室、截圖或提交到 Git。

## 步驟 4：確認計費條件

- 若專案使用**預付制** Cloud Billing，Google 可能要求先預付最低金額（Google 公告提到的最低預付金額為 US$5，請以官方公告為準）並維持正餘額，才能動用促銷抵免額。
- 請在 AI Studio 的專案頁面，或 Cloud Billing 的總覽中確認該專案的計費方案和狀態。
- 這一點我沒有辦法替你驗證，因為它取決於你的帳戶。建議先用 `npm run check:api`（步驟 6）做小額測試，再到帳單頁確認抵免額有被扣用。

## 步驟 5：設定金鑰

有三種方式，擇一即可。

### 方式 A：在程式介面貼上（建議）

啟動程式，把金鑰貼進「1. Google API 金鑰」並按「儲存」。金鑰會用作業系統提供的機制加密保存（Windows DPAPI、macOS Keychain、Linux 的 libsecret／kwallet）。

若系統沒有可用的加密機制（常見於沒有桌面金鑰環的 Linux），程式會拒絕儲存並提示改用方式 B 或 C。

### 方式 B：專案根目錄的 `.env` 檔

```
# 所有平臺通用
cp .env.example .env        # Windows PowerShell 可用：Copy-Item .env.example .env
```

編輯 `.env`：

```
GEMINI_API_KEY=你的金鑰
```

`.env` 已列入 `.gitignore`。

### 方式 C：環境變數

**Windows（PowerShell）**

```powershell
# 只在目前視窗有效
$env:GEMINI_API_KEY = "你的金鑰"
# 永久（之後開啟的視窗生效）
[Environment]::SetEnvironmentVariable("GEMINI_API_KEY", "你的金鑰", "User")
```

**macOS / Linux（bash、zsh）**

```bash
# 只在目前終端機有效
export GEMINI_API_KEY="你的金鑰"
# 永久：寫入 ~/.zshrc 或 ~/.bashrc
echo 'export GEMINI_API_KEY="你的金鑰"' >> ~/.zshrc
```

> macOS 從 Dock 或 Finder 開啟的 App 不會讀到 `~/.zshrc`，這種情況請用方式 A。

**金鑰讀取順序**：介面儲存的金鑰 → 環境變數／`.env`。

## 步驟 6：驗證

```bash
npm install
npm run check:api
```

這個指令會依序測試：

1. 翻譯模型：翻譯中、英、日各一句，並顯示偵測到的語言。
2. Live 逐字辨識：建立連線，送出 1 秒靜音。

全部顯示 ✔ 才算設定完成。這個測試只消耗極少量額度。

## 步驟 7：設定支出上限與預算警示

1. Cloud Console → 帳單 → **預算與快訊**，建立預算，例如每月 US$10，並設定 50%、90%、100% 的電子郵件提醒。
2. 若你的帳戶提供 Gemini API／Vertex AI 的 **Spend Cap**，可以為這個專案設定上限。
3. 預算警示**不會**自動停止服務，只是通知。Spend Cap 達到上限時會中斷呼叫，**活動進行到一半就可能沒有字幕**。正式活動前請預留餘裕。
4. 帳單資料有延遲，實際用量可能略高於上限。

### 費用概估

依 [Gemini API 定價頁](https://ai.google.dev/gemini-api/docs/pricing)（價格會變動，請以官方為準）：

| 項目 | 官方牌價 | 約略換算 |
|---|---|---|
| 即時辨識 `gemini-3.5-transcribe-live` | 音訊輸入 $3.50／百萬 token、文字輸出 $21／百萬 token | 約 US$0.009／分鐘 |
| 翻譯 `gemini-3.5-flash-lite` | 輸入 $0.30、輸出 $2.50／百萬 token | 每次呼叫約 US$0.0003 |

辨識是按音訊串流時間計費，包含沒人說話的空白。開發階段的實測（約 8 至 16 分鐘連線）花費約 8 TWD；依此推算，兩小時活動在「分頁模式」約 45 TWD，在「即時模式」（會多出草稿翻譯的請求）約 60 至 85 TWD。這是推算值，實際請看 Cloud Billing 報表（依 SKU 分組）。

## 疑難排解

| 現象 | 可能原因與處理 |
|---|---|
| `API key not valid` 或 400／401 | 金鑰貼錯、有多餘空白，或已被刪除。重新建立並再貼一次。 |
| 403 `PERMISSION_DENIED` | 該專案未啟用 Generative Language API，或金鑰限制了來源。到「API 與服務」啟用，並檢查金鑰限制。 |
| 404 `model not found` | 模型代碼已更換或帳戶尚無權限。可用環境變數覆寫：`TRANSLATOR_TRANSCRIBE_MODEL`、`TRANSLATOR_TRANSLATE_MODEL`。 |
| 429 `RESOURCE_EXHAUSTED` | 超過速率或額度。稍候重試，或檢查帳單狀態與預付餘額。 |
| 抵免額沒有減少 | 金鑰所屬專案沒有連到有抵免額的帳單帳戶；或預付條件未滿足（步驟 2、4）。 |
| 連線約 10 分鐘後中斷 | Live 工作階段有時間上限。程式會在句子結束時自動換線，若頻繁出現請回報。 |
| 沒有聲音、音量條不動 | 作業系統未授權麥克風。Windows：設定 → 隱私權 → 麥克風；macOS：系統設定 → 隱私權與安全性 → 麥克風；Linux：檢查 PulseAudio／PipeWire 的輸入裝置。 |
| 公司或學校網路連不上 | Live 使用 WebSocket。請確認防火牆放行 `generativelanguage.googleapis.com`。 |

## 安全守則

- 不要把 `.env` 或金鑰提交到版本控制。
- 金鑰外洩時，立即到 AI Studio 刪除並重建。
- 本程式只在本機主程序使用金鑰，不會傳給字幕視窗或其他服務。
- 現場投影前，確認「控制視窗」沒有被分享到螢幕上。
