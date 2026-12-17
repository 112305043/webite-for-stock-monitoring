# 台灣市場洞察

台股市場與產業研究互動網站，整合上市／上櫃盤後行情、三大法人資金流向及 ASIC 產業知識。

## 網站網址

[https://112305043.github.io/webite-for-stock-monitoring/](https://112305043.github.io/webite-for-stock-monitoring/)

## 網站功能

- 顯示加權指數、櫃買指數、官方收盤日期及上市／上櫃個股行情。
- 依股票代號或名稱搜尋官方收盤資料，並查看交易所類股指數漲跌幅。
- 查看上市與上櫃市場的外資、投信、自營商買進、賣出及買賣超金額。
- 查看三大法人近 5 日／20 日上市市場買賣超趨勢，以及上市櫃個股法人買賣超排行。
- 篩選外資、投信、自營商或三大法人，並找出三大法人同步買超／同步賣超個股。
- 閱讀 ASIC 與 GPU 差異、產業鏈、應用領域、趨勢風險及台灣代表公司研究。

## 資料更新與單位

GitHub Actions 會在平日台灣時間下午 4:35 讀取官方盤後資料；提交到 `main` 分支後也會自動重新擷取並發布。GitHub Actions 的實際執行時間可能略有延後。

網站只顯示已公布的資料，並用資料日期核對不同市場。法人市場彙總金額以新台幣元為原始單位，頁面轉為「億元」；個股法人買賣超以「股」呈現。上市與上櫃市場金額分開顯示；法人歷史趨勢使用 TWSE 上市市場彙總資料。TWSE 的外資及陸資金額欄排除外資自營商；外資自營商金額包含在自營商彙總中。TPEx 外資買賣金額若與官方合計不一致，會以官方合計扣除投信與自營商金額核對。未取得或日期不一致的資料會顯示無資料，不以示範數字補值。

本網站整理公開市場資料供研究參考，不提供股價預測，也不構成投資建議。

## 官方資料來源

- [TWSE 每日收盤行情](https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL)
- [TWSE 大盤統計資訊](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20261217&response=json&type=ALLBUT0999)
- [TWSE 三大法人買賣超日報](https://www.twse.com.tw/zh/trading/foreign/t86.html)
- [TWSE 三大法人買賣金額統計表](https://www.twse.com.tw/zh/trading/foreign/bfi82u.html)
- [TPEx 每日收盤行情](https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes)
- [TPEx 櫃買指數](https://www.tpex.org.tw/openapi/v1/tpex_index)
- [TPEx OpenAPI 文件](https://www.tpex.org.tw/openapi/)

## 專案檔案

`index.html`、`assets/site.css`、`assets/app.js` 是網站介面；`scripts/fetch_market_data.py` 會整理官方行情及法人資料，產生 `data/market.json`；`.github/workflows/pages.yml` 會自動更新資料並發布 GitHub Pages。

ASIC 公司業務概述參考公司公開資訊：[世芯-KY](https://www.alchip.com/public/index.php/tw/Investors/financials/overview)、[創意](https://www.guc-asic.com/tw/solutions/ASICDesignService/SoC)、[智原](https://www.faraday-tech.com/tw/content/IR/InvestorRelations)。
