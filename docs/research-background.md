# **Google AI Pro 的 API 抵免額，確實能幫你的即時翻譯系統省錢**

**答案是肯定的，而且我認為值得重新調整前面推薦的開源翻譯架構：保留開源軟體作為前端，改用 Google Cloud 的 AI 服務處理語音辨識與翻譯。**

不過，首先有個重要發現。

## **一、你其實已經累積了約 6 個月的 API 額度**

目前截圖的抵免額合計

# **NT$1,912**

推定為新臺幣，待確認帳戶幣別

約當美元

# **US$60**

6 筆 × 每月 US$10 福利

你的截圖顯示六筆抵免額，分別為 $324、$319、$319、$318、$317、$315，全部顯示「可使用」，剩餘比例均為 100%。

**這些金額極有可能是新臺幣，而不是美元。** Google 官方確認，Google AI Pro 每月提供 US$10 的開發人員抵免額，並依據每次申請時的匯率換算成帳單當地貨幣。這恰好解釋為何六筆金額稍有不同。

[image](https://www.google.com/s2/favicons?domain=https://developers.google.com\&sz=32)

Google for Developers+1



這項福利還有幾個重要規則：

- 每月抵免額可以累積，不必當月用完。
- **每筆自核發日起 12 個月後到期**，不是永久有效。
- 可以用於符合資格的 Google Cloud 服務，包括 Gemini API。
- 已顯示在 Cloud Billing 的抵免額清單中，不代表所有服務都無條件免費，仍須遵守各服務計費及付款設定。

  [image](https://www.google.com/s2/favicons?domain=https://developers.google.com\&sz=32)

  Google for Developers+1



也就是說，你手上應該有約 US$60 的可用 AI 開發預算，而 Google AI Pro 會持續提供每月 US$10 的新額度。對個人開發與偶爾舉辦的維基媒體活動而言，這筆預算相當值得利用。

## **二、2026 年下半年 Google 推出的模型，正好對應你的需求**

這次查到一項比抵免額本身還重要的消息：Google 在 2026 年 8～9 月推出了新的即時語音模型，其中兩個尤其值得注意。

[image](https://www.google.com/s2/favicons?domain=https://blog.google\&sz=32)

blog.google+1



**Gemini 3.5 Transcribe Live**

專門將連續音訊轉成文字，支援 85 種以上語言、自動偵測語言、句內中英混用，以及自訂專有名詞詞彙表。

適合：現場辨識 → 文字翻譯 → 雙語投影字幕

**Gemini 3.5 Live Translate**

專門處理連續的語音翻譯，支援 70 種以上語言，能同時回傳原文辨識與翻譯文字，並提供譯後語音。

適合：直接體驗 AI 同聲傳譯、快速驗證翻譯效果

其中 Live Translate 官方已明確列出下列目標語言：

| 語言     | API 代碼    |
| ------ | --------- |
| 臺灣正體中文 | `zh-Hant` |
| 英語     | `en`      |
| 日語     | `ja`      |

這不是只能翻成簡體中文的方案。

[image](https://www.google.com/s2/favicons?domain=https://docs.cloud.google.com\&sz=32)

Google Cloud Documentation+1



### **不同方案的費用**

根據 Google Cloud 公開的 API 價格，估算連續處理兩小時音訊的成本如下。

| 方案                            | 每小時估計   | 2 小時活動  |
| ----------------------------- | ------- | ------- |
| Transcribe Live（純辨識）          | US$0.54 | US$1.07 |
| Live Translate（語音輸入及輸出）       | US$2.21 | US$4.41 |
| Cloud Speech-to-Text V2（標準模型） | US$1.44 | US$2.88 |

以標準公開牌價估算，未扣除免費用量；Live Translate 假設譯後語音時長與原語音相近。Transcribe Live 尚未加上文字翻譯 API 成本。

[image](https://www.google.com/s2/favicons?domain=https://cloud.google.com\&sz=32)

Google Cloud+1

**以現有約 US$60 抵免額估算的純模型處理時數**

0 小時30 小時60 小時90 小時120 小時Transcribe LiveLive TranslateSpeech-to-Text V2

以抵免額全部符合資格且可用為前提；不含其他服務費用

考量你主要需要的是**字幕，而不是讓 AI 朗讀譯文**，成本較低的 Transcribe Live 加文字翻譯模型，其實更符合需求。

Google 的 Gemini 3.5 Flash-Lite 也專門針對低成本翻譯及文字處理最佳化，可以在辨識後，將英日文翻成臺灣正體中文。

[image](https://www.google.com/s2/favicons?domain=https://aistudio.google.com\&sz=32)

Google AI Studio+1



但要注意，**Live Translate 目前是 Preview 模型**，且工作階段通常要指定目標語言。雖然可以自動辨識來源語音，但這不等於已具備「中文提問就自動翻英、英文提問就自動翻中」的完整路由能力。這部分 Transcribe Live 加自行控制的翻譯邏輯反而更容易處理。

## **三、有哪些開源專案能直接搭配這些抵免額？**

重新搜尋之後，發現了三個比先前更貼近 Google API 的選擇。

**1. [Google Gemini API Cookbook](https://github.com/google-gemini/cookbook?utm_source=chatgpt.com)**

約 18k Stars · Apache 2.0 · Google 官方

包含 Live Translate 和 Transcribe 的官方範例，可讀取原文及翻譯結果。若要開發正式的演講字幕系統，這是我最推薦的起點。

適合度：最高，但需要自行製作字幕前端。

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub+1



**2. [Gemini Live Translate Demos](https://github.com/unrealandychan/gemini-live-translate-demos?utm_source=chatgpt.com)**

MIT · Python · 新專案

提供五種範例，包括即時麥克風翻譯、雙語字幕、影片配音及 SRT 輸出。很適合拿來測試 Wireless GO 的收音與 Live Translate 連線。

適合度：快速概念驗證；目前社群使用與維護紀錄仍少。

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub



**3. [OBS Live Translate](https://github.com/Efron888/obs-live-translate-?utm_source=chatgpt.com)**

GPL 2.0 · OBS 外掛 · 新專案

可以接收 OBS 音訊並呼叫 Gemini 3.5 Live Translate。但目前作者明確將字幕功能列為尚未實作，因此不能直接取代 LocalVocal。

適合度：值得追蹤，尚不適合直接用於正式字幕投影。

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub



這些都是開放原始碼的程式或範例，但 **Gemini 本身是 Google 的專有雲端模型**。所以這會是一套「開源前端＋商業 API」的混合架構，而不是完全離線、所有元件皆開源的系統。

## **四、我會如何重新設計你的翻譯系統？**

**RØDE Wireless GO**

演講及現場提問

**Gemini 3.5 Transcribe Live**

即時辨識及偵測發言語言

**自動翻譯方向判斷**

中文

英文

日文

**Gemini Flash-Lite**

依據原文語言與觀眾需要翻譯

**開源網頁字幕前端 / OBS**

HDMI 投影原文＋翻譯

這個架構的重要優點是翻譯方向由我們決定。例如日語演講可以顯示日文原文及正體中文譯文，英文提問同樣顯示正體中文；如果觀眾改用中文提問，則可以自動翻成英語或日語。

同時可保留 WhisperLiveKit 作為本機備援，以防現場網路或 API 中斷。

## **五、實際啟用抵免額之前，先檢查這些地方**

**確認金額幣別和到期日**

開啟 [Google Cloud Billing](https://console.cloud.google.com/billing?utm_source=chatgpt.com)，核對帳單貨幣，並在抵免額詳細資料中查看每筆核發及到期時間。截圖的「一次性」只是表示每個月各發放一筆獨立抵免額。

**建立與抵免額帳單帳戶連結的 API 專案**

從 [Google AI Studio](https://aistudio.google.com/?utm_source=chatgpt.com) 使用該專案的 API Key。不能只因為 Google AI Pro 訂閱有效，就假設其他專案的 API 呼叫也會獲得抵免。

**注意 API 預付費條件**

Google 2026 年 11 月的新公告指出，透過預付制 Cloud Billing 使用 Gemini API，須先進行最低 US$5 預付並維持正餘額，才能動用促銷抵免額。這不是再贈送的額度，而是可能需要先自行支付的金額。

[image](https://www.google.com/s2/favicons?domain=https://blog.google\&sz=32)

blog.google



**設定支出上限**

Cloud Billing 在 2026 年新增了特定服務的 Spend Cap 功能，Gemini API 和 Vertex AI 都在支援範圍內。可為測試專案設定上限，但要注意它可能直接中斷現場翻譯，而且計費資料延遲仍可能產生少量超額費用。

[image](https://www.google.com/s2/favicons?domain=https://docs.cloud.google.com\&sz=32)

Google Cloud Documentation+1



## **最後結論**

這筆 Google AI Pro 抵免額，讓原本「一定要盡可能完全本機執行」的選擇，多了一條成本相當合理的雲端路線。

**我的建議是先用 Google 官方 Cookbook 驗證 Gemini 3.5 Live Translate 的中英日翻譯品質，再以 Transcribe Live + Flash-Lite 製作正式字幕版。**

這樣可以同時保留開源程式的自主性、降低現場設備的 GPU 需求，而且每月 US$10 的抵免額應該足以支付多次小型活動的純字幕翻譯測試。

目前最重要的不是再找一個大型開源 AI 模型，而是先驗證這套雲端混合方案的三項實際性能：**臺灣正體中文品質、不同語言接續發言時的穩定性，以及從講話到投影字幕的端到端延遲。**