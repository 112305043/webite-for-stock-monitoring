# 盤中行情串接說明

網站已預留盤中行情介面。GitHub Pages 只負責呈現畫面，不能安全地直接保存行情服務 API Key；真正的盤中資料必須由後端服務取得，再提供給網站。

目前 `assets/live-config.js` 的 `endpoint` 是空字串，因此網站會顯示「盤中行情待設定」，並使用有日期標示的官方盤後快照。請勿把 API Key 放進此設定檔或任何前端 JavaScript。

## 啟用步驟

1. 選擇允許公開網站展示的行情服務，確認資料授權範圍、延遲、可展示市場及訪客數限制。
2. 部署一個 HTTPS 後端端點，由後端保管行情服務憑證並輸出下方 JSON 格式。
3. 後端需允許 `https://112305043.github.io` 跨來源讀取（CORS），回應 `Content-Type: application/json`，且不可要求把服務商密鑰放在網址或瀏覽器。
4. 將 `assets/live-config.js` 的 `endpoint` 設成該公開端點網址，提交到 `main`；GitHub Pages 會在提交後重新發布。
5. 在台灣平日 09:00–13:30 開啟網站，確認畫面顯示服務來源與更新時間，並確認資料日期、成交價和指數都與服務商一致。

## API 回應格式

回應必須是完整 JSON。以下只展示欄位結構；`null` 是文件中的佔位值，正式服務要填入有效行情。正式回應的 `quotes` 必須涵蓋網站盤後快照裡每個相同 `market` 與 `code` 的標的。

```json
{
  "updatedAt": "2026-01-01T01:00:00Z",
  "source": "行情服務名稱",
  "delaySeconds": 20,
  "indices": {
    "taiex": { "date": "2026-01-01", "close": null, "change": null, "changePct": null },
    "tpex": { "date": "2026-01-01", "close": null, "change": null, "changePct": null }
  },
  "sectors": [
    { "name": "半導體", "changePct": null }
  ],
  "quotes": [
    {
      "market": "上市", "code": "2330", "name": "台積電",
      "date": "2026-01-01", "industry": "半導體",
      "marketIndustry": "半導體", "close": null,
      "change": null, "changePct": null
    }
  ]
}
```

- `updatedAt` 使用 ISO 8601 時間並帶時區；資料超過 120 秒或時間無效時，網站會拒絕該次回應並退回盤後資料。
- `indices.taiex` 與 `indices.tpex` 各需提供 `close`、`change`、`changePct` 和資料日期 `date`。
- `sectors` 每筆提供類股名稱 `name` 及漲跌幅 `changePct`。
- `quotes` 每筆至少提供市場 `market`、代號 `code`、名稱 `name`、產業 `industry`、收盤／最新成交價 `close`、漲跌 `change`、漲跌幅 `changePct` 及日期 `date`；`marketIndustry` 用於上市公司對應官方類股。市場名稱需與快照相同（例如「上市」、「上櫃」）。
- 若缺少任何快照標的、必要欄位、指數或類股資料，網站會退回官方盤後快照，避免只更新部分畫面。
- `source` 請填實際資料服務名稱；`delaySeconds` 請填供應商公布的延遲秒數。不得用舊資料更新時間或自行標示即時。

## 更新與資料限制

- 使用者開著網頁時，瀏覽器每 15 秒向端點讀取一次；只有台灣平日 09:00–13:30 會套用盤中行情。週末、休市及收盤後改顯示官方盤後快照。
- 使用者關閉網頁後，瀏覽器端不會繼續輪詢。GitHub Pages 本身也不會代替後端抓取或推送盤中資料。
- 三大法人個股買賣超及市場彙總仍以交易所公布的盤後資料為準。盤中未公布時，網站不會把前一日法人買賣超當作當日訊號；盤中個股觀察會明確排除尚未公布的法人資料。
- 行情服務必須有權限供此網站公開呈現。免費或延遲資料的使用範圍依供應商授權為準。

目前尚未設定資料服務或部署行情後端，所以公開網站仍會顯示盤後資料與待連線狀態。
