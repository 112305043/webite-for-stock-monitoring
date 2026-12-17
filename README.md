# 台灣市場洞察

台股市場與產業研究互動網站。GitHub Actions 會擷取官方盤後行情並發布到 GitHub Pages，不必在電腦安裝程式。

## 網站內容

- 市場摘要、加權與櫃買指數、官方收盤日期。
- 依股票代號或名稱搜尋 TWSE／TPEx 盤後收盤資料。
- TWSE 類股指數漲跌幅。
- 法人買賣超與歷史 K 線資料尚未接入，因此不顯示假設數值。
- ASIC 產業鏈、ASIC 與 GPU 比較、台灣代表公司研究。

## 發布

專案已附 GitHub Pages Actions 設定。將這個專案的檔案推送到 GitHub 儲存庫的 `main` 分支後，Actions 會自動發布網站。完成後網址格式為：

網站網址：<https://112305043.github.io/webite-for-stock-monitoring/>

## 資料說明

首頁指數與個股收盤行情由 GitHub Actions 定期讀取臺灣證券交易所及證券櫃檯買賣中心的公開資料，網站會標示資料日期。這是盤後收盤資料，不是盤中即時報價。排程設於平日台灣時間下午 4:35，GitHub 可能延後執行。

法人買賣超與歷史 K 線目前尚未接入，因此相關頁面不顯示數字；行情來源故障或欄位無法辨識時，也會顯示無資料，不以假設數字補上。

ASIC 公司業務概述參考公司公開資訊：[世芯-KY](https://www.alchip.com/public/index.php/tw/Investors/financials/overview)、[創意](https://www.guc-asic.com/tw/solutions/ASICDesignService/SoC)、[智原](https://www.faraday-tech.com/tw/content/IR/InvestorRelations)。

行情資料來源：

- [TWSE 每日收盤行情](https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL)
- [TWSE 大盤統計資訊](https://www.twse.com.tw/exchangeReport/MI_INDEX?date=20261217&response=html&type=ALLBUT0999)
- [TPEx 每日收盤行情](https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes)
- [TPEx 櫃買指數資料](https://www.tpex.org.tw/openapi/v1/tpex_index)

`index.html`、`assets/site.css`、`assets/app.js` 是網站檔案；GitHub Actions 負責擷取官方收盤資料並發布網站，不必在電腦安裝程式。
