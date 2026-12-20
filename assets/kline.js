(() => {
  const form = document.getElementById("history-search");
  const queryInput = document.getElementById("history-query");
  const resultTarget = document.getElementById("history-search-results");
  const chartTarget = document.getElementById("candle-chart");
  const statusTarget = document.getElementById("history-status"); const indexButtons = [...document.querySelectorAll("[data-index-market]")];
  if (!form || !queryInput || !resultTarget || !chartTarget || !statusTarget) return;

  const monthCache = new Map(); const indexCache = new Map();
  let selectedQuote = null; let selectedIndex = null;
  let visibleDays = 30;
  let requestSequence = 0;

  function htmlEscape(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function cleanNumber(value) {
    if (value === null || value === undefined) return null;
    const text = String(value).replace(/,/g, "").replace(/[▲▼]/g, "").trim();
    if (!text || text === "--" || text === "-" || text.startsWith("X")) return null;
    const result = Number(text);
    return Number.isFinite(result) ? result : null;
  }

  function parseDate(value) {
    const text = String(value ?? "").replace(/[＊*]/g, "").trim();
    let match = text.match(/^(\d{2,4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (match) {
      let year = Number(match[1]);
      if (year < 1911) year += 1911;
      return `${year}-${String(Number(match[2])).padStart(2, "0")}-${String(Number(match[3])).padStart(2, "0")}`;
    }
    const digits = text.replace(/\D/g, "");
    if (digits.length === 7 || digits.length === 8) {
      let year = Number(digits.slice(0, digits.length - 4));
      if (year < 1911) year += 1911;
      const month = digits.slice(-4, -2), day = digits.slice(-2);
      return `${year}-${month}-${day}`;
    }
    return "";
  }

  function dateLabel(value) {
    return value ? value.replaceAll("-", "/") : "--";
  }

  function marketQuotes() {
    return typeof marketData !== "undefined" && Array.isArray(marketData?.quotes) ? marketData.quotes : [];
  }

  function searchStocks(query) {
    const needle = query.trim().toLocaleLowerCase("zh-TW");
    const rows = marketQuotes().filter(stock =>
      String(stock.code).toLocaleLowerCase("zh-TW").includes(needle) ||
      String(stock.name).toLocaleLowerCase("zh-TW").includes(needle)
    );
    return rows.sort((a, b) => {
      const aExact = String(a.code) === needle || String(a.name).toLocaleLowerCase("zh-TW") === needle;
      const bExact = String(b.code) === needle || String(b.name).toLocaleLowerCase("zh-TW") === needle;
      return Number(bExact) - Number(aExact) || String(a.code).localeCompare(String(b.code));
    }).slice(0, 8);
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const query = queryInput.value.trim();
    if (!query) {
      resultTarget.innerHTML = "<p class='body-copy'>請輸入股票代號或公司名稱。</p>";
      return;
    }
    const matches = searchStocks(query); const rows = matches.filter(stock => stock.market === "上市");
    if (!rows.length) {
      if (matches.length) { resultTarget.innerHTML = "<p class='body-copy'>找到上櫃股票，請使用下方 TPEx 官方歷史行情連結查詢。</p>"; return; } const waiting = marketQuotes().length ? `官方收盤資料找不到「${htmlEscape(query)}」，請確認代號或等盤後資料更新。` : "官方行情載入中，請稍後再查詢。";
      resultTarget.innerHTML = `<p class='body-copy'>${waiting}</p>`;
      return;
    }
    if (!rows.length) { resultTarget.innerHTML = "<p class='body-copy'>找到上櫃股票，請至 <a href=\"https://www.tpex.org.tw/zh-tw/mainboard/trading/info/stock-pricing.html\" target=\"_blank\" rel=\"noreferrer\">TPEx 官方歷史行情頁</a> 查詢。</p>"; return; } resultTarget.innerHTML = rows.map(stock => `
      <button class="history-result" type="button" data-history-code="${htmlEscape(stock.code)}">
        <span class="history-result-code">${htmlEscape(stock.code)}</span>
        <span class="history-result-name">${htmlEscape(stock.name)}</span>
        <span class="history-result-market">${htmlEscape(stock.market || "")} · 收盤 ${cleanNumber(stock.close)?.toLocaleString("zh-TW") ?? "--"}</span>
        <span class="history-result-action">查看 K 線 →</span>
      </button>
    `).join("");
  });

  indexButtons.forEach(indexButton => indexButton.addEventListener("click", () => { selectedIndex = indexButton.dataset.indexMarket; selectedQuote = null; resultTarget.innerHTML = ""; indexButtons.forEach(button => { const active = button === indexButton; button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active)); }); loadIndexCandles(selectedIndex); })); resultTarget.addEventListener("click", event => {
    const button = event.target.closest("[data-history-code]");
    if (!button) return;
    selectedIndex = false; selectedQuote = marketQuotes().find(stock => String(stock.code) === button.dataset.historyCode) || null;
    if (selectedIndex) loadIndexCandles(selectedIndex); else if (selectedQuote) loadCandles();
  });

  document.querySelectorAll("[data-history-days]").forEach(button => button.addEventListener("click", () => {
    visibleDays = Number(button.dataset.historyDays) || 30;
    document.querySelectorAll("[data-history-days]").forEach(option => option.classList.toggle("active", option === button));
    if (selectedIndex) loadIndexCandles(selectedIndex); else if (selectedQuote) loadCandles();
  }));

  function monthStart(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  function monthsForRange(days) {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    const cursor = monthStart(start);
    const result = [];
    while (cursor <= end) {
      result.push({ year: cursor.getFullYear(), month: cursor.getMonth() + 1 });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return { start, months: result };
  }

  function getFieldIndex(fields, pattern, fallback) {
    const index = fields.findIndex(field => pattern.test(String(field).replace(/\s/g, "")));
    return index >= 0 ? index : fallback;
  }

  async function monthlyCandles(stock, year, month) { if (stock.market !== "上市") return [];
    const cacheKey = `${stock.market}:${stock.code}:${year}-${String(month).padStart(2, "0")}`;
    if (monthCache.has(cacheKey)) return monthCache.get(cacheKey);
    const promise = (async () => {
      let url, tableRows, fields, volumeMultiplier = 1;
      if (stock.market === "上市") {
        const params = new URLSearchParams({ date: `${year}${String(month).padStart(2, "0")}01`, stockNo: String(stock.code), response: "json" });
        url = `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?${params}`;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`TWSE ${response.status}`);
        const payload = await response.json();
        if (payload.stat !== "OK" || !Array.isArray(payload.data)) return [];
        fields = payload.fields || [];
        tableRows = payload.data;
      } else if (stock.market === "上櫃") {
        const params = new URLSearchParams({ code: String(stock.code), date: `${year}/${String(month).padStart(2, "0")}/01`, id: "", response: "json" });
        url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?${params}`;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`TPEx ${response.status}`);
        const payload = await response.json();
        const table = Array.isArray(payload.tables) ? payload.tables.find(item => Array.isArray(item.data)) : null;
        tableRows = table?.data || payload.data || [];
        fields = table?.fields || payload.fields || [];
        if (!Array.isArray(tableRows)) return [];
        volumeMultiplier = 1000;
      } else {
        return [];
      }

      const dateIndex = getFieldIndex(fields, /日期|日期/, 0);
      const volumeIndex = getFieldIndex(fields, /成交股數|成交仟股|成交張數/, 1);
      const openIndex = getFieldIndex(fields, /開盤/, 3);
      const highIndex = getFieldIndex(fields, /最高/, 4);
      const lowIndex = getFieldIndex(fields, /最低/, 5);
      const closeIndex = getFieldIndex(fields, /收盤/, 6);
      return tableRows.map(row => {
        const date = parseDate(row[dateIndex]);
        const open = cleanNumber(row[openIndex]), high = cleanNumber(row[highIndex]);
        const low = cleanNumber(row[lowIndex]), close = cleanNumber(row[closeIndex]);
        const volume = cleanNumber(row[volumeIndex]);
        if (!date || open === null || high === null || low === null || close === null) return null;
        return { date, open, high, low, close, volume: Math.max(0, (volume || 0) * volumeMultiplier) };
      }).filter(Boolean);
    })();
    monthCache.set(cacheKey, promise);
    promise.catch(() => monthCache.delete(cacheKey));
    return promise;
  }

  async function loadCandles() {
    const stock = selectedQuote;
    if (!stock) return;
    const requestId = ++requestSequence;
    const range = monthsForRange(visibleDays);
    const latestDate = marketData?.markets?.twse?.date;
    statusTarget.textContent = `${stock.code} ${stock.name} · 讀取 ${stock.market} 官方歷史資料…`;
    chartTarget.innerHTML = "<div class='data-message'>正在載入官方日 K 線資料。</div>";
    try {
      const monthly = await Promise.all(range.months.map(({ year, month }) => monthlyCandles(stock, year, month)));
      if (requestId !== requestSequence) return;
      const startKey = `${range.start.getFullYear()}-${String(range.start.getMonth() + 1).padStart(2, "0")}-${String(range.start.getDate()).padStart(2, "0")}`;
      const rows = [...new Map(monthly.flat().filter(row => row.date >= startKey && (!latestDate || row.date <= latestDate)).map(row => [row.date, row])).values()]
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!rows.length) {
        statusTarget.textContent = `${stock.code} ${stock.name} · 沒有可呈現的官方資料`;
        chartTarget.innerHTML = "<div class='data-message'>所選期間沒有已公布的官方 K 線資料。</div>";
        return;
      }
      renderCandleChart(stock, rows);
      statusTarget.textContent = `官方日資料 · ${dateLabel(rows[0].date)} 至 ${dateLabel(rows.at(-1).date)} · ${rows.length} 個交易日`;
    } catch (error) {
      if (requestId !== requestSequence) return;
      statusTarget.textContent = `${stock.code} ${stock.name} · 官方歷史資料暫時無法取得`;
      chartTarget.innerHTML = "<div class='data-message'>交易所歷史資料目前無法讀取，請稍後再試。頁面不會以示範數字填補。</div>";
      console.error("Unable to load official historical stock candles", error);
    }
  }

  async function loadIndexData(market) {
    const cacheKey = "index:" + market;
    if (indexCache.has(cacheKey)) return indexCache.get(cacheKey);
    const promise = (async () => {
      const file = market === "tpex" ? "data/tpex-index-history.json" : "data/taiex-history.json";
      const response = await fetch(file, { cache: "no-store" });
      if (!response.ok) throw new Error((market === "tpex" ? "TPEx" : "TWSE") + " index " + response.status);
      const payload = await response.json();
      const table = Array.isArray(payload.tables) ? payload.tables.find(item => Array.isArray(item.data)) : null;
      const fields = table?.fields || payload.fields || [];
      const records = table?.data || payload.data || [];
      const dateIndex = getFieldIndex(fields, /日期|date/i, 0);
      const openIndex = getFieldIndex(fields, /開市|開盤|open|openingindex/i, 1);
      const highIndex = getFieldIndex(fields, /最高|high|highestindex/i, 2);
      const lowIndex = getFieldIndex(fields, /最低|low|lowestindex/i, 3);
      const closeIndex = getFieldIndex(fields, /收市|收盤|close|closingindex/i, 4);
      return records.map(record => {
        const values = Array.isArray(record) ? record : null;
        const pick = (index, keys) => {
          if (values) return values[index];
          for (const key of keys) if (record && record[key] !== undefined) return record[key];
          return null;
        };
        const date = parseDate(pick(dateIndex, ["date", "日期", "資料日期"]));
        const open = cleanNumber(pick(openIndex, ["open", "開市", "開盤"]));
        const high = cleanNumber(pick(highIndex, ["high", "最高", "最高價"]));
        const low = cleanNumber(pick(lowIndex, ["low", "最低", "最低價"]));
        const close = cleanNumber(pick(closeIndex, ["close", "收市", "收盤", "收市指數"]));
        if (!date || open === null || high === null || low === null || close === null || high < Math.max(open, close) || low > Math.min(open, close)) return null;
        return { date, open, high, low, close };
      }).filter(Boolean);
    })();
    indexCache.set(cacheKey, promise);
    promise.catch(() => indexCache.delete(cacheKey));
    return promise;
  }

  async function loadIndexCandles(market) {
    const isTpex = market === "tpex";
    const indexName = isTpex ? "櫃買指數" : "加權指數";
    const sourceName = isTpex ? "TPEx 證券櫃檯買賣中心" : "TWSE 臺灣證券交易所";
    const requestId = ++requestSequence;
    const range = monthsForRange(visibleDays);
    const marketDate = isTpex ? (marketData?.indices?.tpex?.date || marketData?.markets?.tpex?.date) : (marketData?.indices?.taiex?.date || marketData?.markets?.twse?.date);
    statusTarget.textContent = indexName + " · 讀取" + sourceName + "官方歷史資料…";
    chartTarget.innerHTML = "<div class='data-message'>正在載入官方" + indexName + "日 K 線。</div>";
    try {
      const allRows = await loadIndexData(market);
      if (requestId !== requestSequence) return;
      const startKey = range.start.getFullYear() + "-" + String(range.start.getMonth() + 1).padStart(2, "0") + "-" + String(range.start.getDate()).padStart(2, "0");
      const rows = [...new Map(allRows.filter(row => row.date >= startKey && (!marketDate || row.date <= marketDate)).map(row => [row.date, row])).values()].sort((a, b) => a.date.localeCompare(b.date));
      if (!rows.length) {
        statusTarget.textContent = indexName + " · 所選期間沒有可呈現的官方資料";
        chartTarget.innerHTML = "<div class='data-message'>所選期間沒有已公布的" + indexName + "日 K 線。</div>";
        return;
      }
      renderIndexChart(rows, indexName);
      statusTarget.textContent = sourceName + "官方指數日資料 · " + dateLabel(rows[0].date) + " 至 " + dateLabel(rows.at(-1).date) + " · " + rows.length + " 個交易日";
    } catch (error) {
      if (requestId !== requestSequence) return;
      statusTarget.textContent = indexName + " · 官方歷史資料暫時無法取得";
      chartTarget.innerHTML = "<div class='data-message'>交易所指數歷史資料目前無法讀取，請稍後再試。</div>";
      console.error("Unable to load official " + indexName + " candles", error);
    }
  }

  function renderIndexChart(rows, indexName) {
    const width = 1040, height = 400, left = 70, right = 18, top = 22, bottom = 345;
    const plotWidth = width - left - right;
    const highs = rows.map(row => row.high), lows = rows.map(row => row.low);
    let minPrice = Math.min(...lows), maxPrice = Math.max(...highs);
    const padding = Math.max((maxPrice - minPrice) * 0.06, maxPrice * 0.003, 0.01);
    minPrice -= padding; maxPrice += padding;
    const priceY = value => top + ((maxPrice - value) / (maxPrice - minPrice)) * (bottom - top);
    const step = plotWidth / rows.length, bodyWidth = Math.max(2.5, Math.min(12, step * 0.58));
    const grid = Array.from({ length: 5 }, (_, index) => {
      const y = top + (bottom - top) * index / 4, value = maxPrice - (maxPrice - minPrice) * index / 4;
      return "<line class='kline-grid' x1='" + left + "' y1='" + y + "' x2='" + (width - right) + "' y2='" + y + "'/><text class='kline-axis-label' x='" + (left - 10) + "' y='" + (y + 4) + "' text-anchor='end'>" + value.toLocaleString("zh-TW", { maximumFractionDigits: 2 }) + "</text>";
    }).join("");
    const bars = rows.map((row, index) => {
      const x = left + index * step + step / 2, color = row.close >= row.open ? "rise" : "fall";
      const yOpen = priceY(row.open), yClose = priceY(row.close), bodyY = Math.min(yOpen, yClose), bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
      const labelStep = Math.max(1, Math.ceil(rows.length / 7));
      const tick = index % labelStep === 0 || index === rows.length - 1 ? "<text class='kline-date-label' x='" + x + "' y='382' text-anchor='middle'>" + row.date.slice(5).replace("-", "/") + "</text>" : "";
      const title = dateLabel(row.date) + "　開 " + row.open.toLocaleString("zh-TW") + "　高 " + row.high.toLocaleString("zh-TW") + "　低 " + row.low.toLocaleString("zh-TW") + "　收 " + row.close.toLocaleString("zh-TW");
      return "<g class='kline-candle " + color + "'><title>" + htmlEscape(title) + "</title><line x1='" + x + "' y1='" + priceY(row.high) + "' x2='" + x + "' y2='" + priceY(row.low) + "'/><rect x='" + (x - bodyWidth / 2) + "' y='" + bodyY + "' width='" + bodyWidth + "' height='" + bodyHeight + "' rx='0.8'/>" + tick + "</g>";
    }).join("");
    const last = rows.at(-1), previous = rows.at(-2), change = previous ? last.close - previous.close : null;
    const changeClass = change > 0 ? "up" : change < 0 ? "down" : "";
    chartTarget.innerHTML = "<div class='kline-summary'><div><span>大盤 · " + htmlEscape(indexName) + "</span><strong>收盤 " + last.close.toLocaleString("zh-TW", { maximumFractionDigits: 2 }) + "</strong></div><em class='" + changeClass + "'>" + (change === null ? "" : (change > 0 ? "+" : "") + change.toLocaleString("zh-TW", { maximumFractionDigits: 2 }) + " · ") + dateLabel(last.date) + "</em></div><div class='kline-svg-scroll'><svg class='kline-svg' viewBox='0 0 " + width + " " + height + "' role='img' aria-label='" + htmlEscape(indexName) + "近 " + visibleDays + " 日 K 線'>" + grid + bars + "</svg></div>";
  }

  function renderCandleChart(stock, rows) {
    const width = 1040, height = 400;
    const left = 70, right = 18, top = 22, priceBottom = 265, volumeTop = 297, volumeBottom = 354;
    const plotWidth = width - left - right;
    const highs = rows.map(row => row.high), lows = rows.map(row => row.low);
    let minPrice = Math.min(...lows), maxPrice = Math.max(...highs);
    const padding = Math.max((maxPrice - minPrice) * 0.06, maxPrice * 0.003, 0.01);
    minPrice -= padding; maxPrice += padding;
    const priceY = value => top + ((maxPrice - value) / (maxPrice - minPrice)) * (priceBottom - top);
    const volumeMax = Math.max(1, ...rows.map(row => row.volume));
    const step = plotWidth / rows.length;
    const bodyWidth = Math.max(2.5, Math.min(12, step * 0.58));
    const grid = Array.from({ length: 5 }, (_, index) => {
      const y = top + (priceBottom - top) * index / 4;
      const value = maxPrice - (maxPrice - minPrice) * index / 4;
      return `<line class="kline-grid" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text class="kline-axis-label" x="${left - 10}" y="${y + 4}" text-anchor="end">${value.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}</text>`;
    }).join("");
    const bars = rows.map((row, index) => {
      const x = left + index * step + step / 2;
      const colorClass = row.close >= row.open ? "rise" : "fall";
      const yOpen = priceY(row.open), yClose = priceY(row.close);
      const bodyY = Math.min(yOpen, yClose), bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
      const volumeHeight = Math.max(1, row.volume / volumeMax * (volumeBottom - volumeTop));
      const labelStep = Math.max(1, Math.ceil(rows.length / 7));
      const tick = index % labelStep === 0 || index === rows.length - 1
        ? `<text class="kline-date-label" x="${x}" y="382" text-anchor="middle">${row.date.slice(5).replace("-", "/")}</text>` : "";
      const title = `${dateLabel(row.date)}　開 ${row.open.toLocaleString("zh-TW")}　高 ${row.high.toLocaleString("zh-TW")}　低 ${row.low.toLocaleString("zh-TW")}　收 ${row.close.toLocaleString("zh-TW")}　量 ${Math.round(row.volume / 1000).toLocaleString("zh-TW")} 張`;
      return `<g class="kline-candle ${colorClass}"><title>${htmlEscape(title)}</title><line x1="${x}" y1="${priceY(row.high)}" x2="${x}" y2="${priceY(row.low)}"/><rect x="${x - bodyWidth / 2}" y="${bodyY}" width="${bodyWidth}" height="${bodyHeight}" rx="0.8"/><rect class="kline-volume" x="${x - bodyWidth / 2}" y="${volumeBottom - volumeHeight}" width="${bodyWidth}" height="${volumeHeight}" rx="0.8"/>${tick}</g>`;
    }).join("");
    const last = rows.at(-1), previous = rows.at(-2);
    const change = previous ? last.close - previous.close : null;
    const changeClass = change > 0 ? "up" : change < 0 ? "down" : "";
    chartTarget.innerHTML = `
      <div class="kline-summary"><div><span>${htmlEscape(stock.market)} · ${htmlEscape(stock.code)} ${htmlEscape(stock.name)}</span><strong>收盤 ${last.close.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}</strong></div><em class="${changeClass}">${change === null ? "" : `${change > 0 ? "+" : ""}${change.toLocaleString("zh-TW", { maximumFractionDigits: 2 })} · `}${dateLabel(last.date)}</em></div>
      <div class="kline-svg-scroll"><svg class="kline-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${htmlEscape(stock.name)}近 ${visibleDays} 日 K 線與成交量">
        ${grid}<line class="kline-volume-rule" x1="${left}" y1="${volumeTop - 7}" x2="${width - right}" y2="${volumeTop - 7}"/><text class="kline-axis-label" x="${left - 10}" y="${volumeTop + 8}" text-anchor="end">成交量</text>${bars}
      </svg></div>`;
  }
})();
