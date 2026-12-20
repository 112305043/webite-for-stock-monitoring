"""Build a transparent static snapshot from official TWSE and TPEx feeds."""

from __future__ import annotations

import json
import re
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "market.json"
TZ_TAIPEI = ZoneInfo("Asia/Taipei")
TWSE_WEB = "https://www.twse.com.tw/rwd/zh"
TWSE_OPEN = "https://openapi.twse.com.tw/v1"
TPEX_OPEN = "https://www.tpex.org.tw/openapi/v1"

INDUSTRY_BY_CODE = {
    "2330": "半導體", "3661": "ASIC 設計", "3443": "ASIC 設計", "3035": "ASIC 設計",
    "2382": "AI 伺服器", "6669": "AI 伺服器", "2376": "AI 伺服器",
    "3017": "電子零組件", "2317": "電子零組件", "2308": "電子零組件",
    "3037": "PCB", "3711": "半導體", "2454": "半導體", "2881": "金融", "2603": "航運",
}; INDUSTRY_NAME_BY_CODE = {
    "01": "水泥", "02": "食品", "03": "塑膠", "04": "紡織纖維", "05": "電機機械",
    "06": "電器電纜", "08": "玻璃陶瓷", "09": "造紙", "10": "鋼鐵", "11": "橡膠",
    "12": "汽車", "14": "建材營造", "15": "航運", "16": "觀光餐旅", "17": "金融保險",
    "18": "貿易百貨", "19": "綜合", "20": "其他", "21": "化學", "22": "生技醫療",
    "23": "油電燃氣", "24": "半導體", "25": "電腦及週邊設備", "26": "光電",
    "27": "通信網路", "28": "電子零組件", "29": "電子通路", "30": "資訊服務",
    "31": "其他電子", "32": "文化創意", "33": "農業科技", "35": "綠能環保",
    "36": "數位雲端", "37": "運動休閒", "38": "居家生活", "80": "管理股票",
}


def industry_name(value):
    text = str(value or "").strip()
    if not text:
        return None
    match = re.match(r"^0*(\d{1,2})", text)
    if match and match.group(1).zfill(2) in INDUSTRY_NAME_BY_CODE:
        return INDUSTRY_NAME_BY_CODE[match.group(1).zfill(2)]
    normalized = re.sub(r"[\s　]", "", text).rstrip("業")
    aliases = {
        "金融": "金融保險", "金融業": "金融保險", "半導體業": "半導體",
        "電腦及週邊設備業": "電腦及週邊設備", "電子零組件業": "電子零組件",
        "航運業": "航運", "觀光事業": "觀光餐旅", "觀光餐旅業": "觀光餐旅",
        "電信網路": "通信網路", "通信網路業": "通信網路", "油電燃氣業": "油電燃氣",
        "生技醫療業": "生技醫療", "化學工業": "化學", "其他電子業": "其他電子",
        "電子通路業": "電子通路", "資訊服務業": "資訊服務", "光電業": "光電",
    }
    if normalized in aliases:
        return aliases[normalized]
    for name in INDUSTRY_NAME_BY_CODE.values():
        if normalized == name or normalized == name.rstrip("業"):
            return name
    return normalized if re.search(r"[\u4e00-\u9fff]", normalized) else None


def fetch_industry_map(errors):
    industry_by_code = {}
    feeds = (
        ("TWSE", f"{TWSE_OPEN}/opendata/t187ap03_L"),
        ("TPEx", f"{TPEX_OPEN}/mopsfin_t187ap03_O"),
    )
    for market_name, url in feeds:
        try:
            rows = fetch_json(url)
            if not isinstance(rows, list):
                raise ValueError("官方公司產業資料格式不是 JSON 陣列")
            added = 0
            for row in rows:
                if not isinstance(row, dict):
                    continue
                code = str(find_value(row, "公司代號", "SecuritiesCompanyCode", "證券代號", "Code") or "").strip()
                industry = industry_name(find_value(row, "產業別", "產業類別", "Industry", "IndustryCat", "ProductComplex", "SecuritiesIndustryCode"))
                if re.fullmatch(r"\d{4,6}", code) and industry:
                    industry_by_code[code] = industry
                    added += 1
            if not added:
                raise ValueError("官方公司產業資料沒有可辨識的代號與產業別")
        except (HTTPError, URLError, TimeoutError, ValueError, TypeError) as exc:
            errors.append({"source": f"{market_name} 公司產業分類", "message": str(exc)[:220]})
    return industry_by_code





def fetch_json(url: str):
    request = Request(
        url,
        headers={
            "Accept": "application/json,text/plain,*/*",
            "User-Agent": "TaiwanMarketIntelligence/1.0 (official public market data)",
            "Referer": "https://www.twse.com.tw/",
        },
    )
    with urlopen(request, timeout=60) as response:
        return json.loads(response.read().decode("utf-8-sig"))


def clean_number(value):
    if value is None:
        return None
    text = str(value).strip().replace(",", "").replace("　", "")
    if not text or text in {"--", "-", "X", "N/A", "null"} or "X" in text.upper():
        return None
    text = text.replace("＋", "+").replace("－", "-").replace("▲", "").replace("▼", "-")
    text = re.sub(r"[^0-9.+-]", "", text)
    if text in {"", "+", "-", ".", "+.", "-."}:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def normalize_date(value):
    if value is None:
        return None
    text = re.sub(r"\D", "", str(value).strip())
    try:
        if len(text) == 8:
            return datetime.strptime(text, "%Y%m%d").date().isoformat()
        if len(text) == 7:
            roc_year = int(text[:3])
            return datetime.strptime(f"{roc_year + 1911}{text[3:]}", "%Y%m%d").date().isoformat()
    except ValueError:
        return None
    return None


def find_value(record: dict, *names):
    lowered = {str(key).strip().casefold(): value for key, value in record.items()}
    for name in names:
        value = lowered.get(str(name).strip().casefold())
        if value not in (None, ""):
            return value
    return None


def twse_tables(payload):
    tables = payload.get("tables") or []
    if not tables and payload.get("fields") and payload.get("data"):
        tables = [payload]
    for table in tables:
        fields = table.get("fields") or []
        rows = table.get("data") or []
        for row in rows:
            if isinstance(row, dict):
                yield table, row
            elif fields and isinstance(row, (list, tuple)):
                yield table, dict(zip(fields, row))


def fetch_twse_market(errors, industry_by_code=None):
    today = datetime.now(TZ_TAIPEI).date()
    for offset in range(0, 11):
        requested = today - timedelta(days=offset)
        if requested.weekday() >= 5:
            continue
        params = urlencode({"date": requested.strftime("%Y%m%d"), "type": "ALLBUT0999", "response": "json"})
        try:
            payload = fetch_json(f"{TWSE_WEB}/afterTrading/MI_INDEX?{params}")
        except (HTTPError, URLError, TimeoutError, ValueError) as exc:
            if offset == 0:
                errors.append({"source": "TWSE 指數", "message": str(exc)[:220]})
            continue
        if payload.get("stat") not in {"OK", "ok", "SUCCESS"}:
            continue

        index = None
        sectors = []
        stock_rows = []
        market_date = normalize_date(payload.get("date")) or requested.isoformat()
        for table, row in twse_tables(payload):
            label = str(find_value(row, "指數", "項目") or "").strip()
            title = str(table.get("title") or "")
            fields = table.get("fields") or []
            if {"證券代號", "證券名稱", "收盤價"}.issubset(set(fields)):
                stock_rows.append(row)
            close = clean_number(find_value(row, "收盤指數", "收盤", "Close"))
            change = clean_number(find_value(row, "漲跌點數", "漲跌", "Change"))
            change_pct = clean_number(find_value(row, "漲跌百分比(%)", "漲跌百分比（%）", "漲跌百分比", "漲跌幅(%)", "漲跌幅", "ChangePercent"))
            direction = str(find_value(row, "漲跌(+/-)", "漲跌方向") or "").strip()
            if direction in {"-", "－", "▼"} and change is not None:
                change = -abs(change)
            elif direction in {"+", "＋", "▲"} and change is not None:
                change = abs(change)
            if label == "發行量加權股價指數" and close is not None:
                index = {
                    "date": market_date,
                    "close": close,
                    "change": change,
                    "changePct": change_pct,
                    "source": "TWSE MI_INDEX",
                }
            if "類指數" in label and close is not None and change_pct is not None:
                sectors.append({"name": label.replace("類指數", ""), "changePct": change_pct})
            # Some MI_INDEX responses label the index rows with the table heading.
            if close is not None and "發行量加權股價指數" in title and not index:
                index = {
                    "date": market_date,
                    "close": close,
                    "change": change,
                    "changePct": change_pct,
                    "source": "TWSE MI_INDEX",
                }
        if index:
            quotes = parse_quotes(stock_rows, "上市", errors, default_date=market_date, industry_by_code=industry_by_code) if stock_rows else []
            # Some releases omit individual closing quotes from MI_INDEX. In that
            # case, request that exact date; never use the slower latest-day feed.
            if not quotes:
                try:
                    quote_params = urlencode({"date": requested.strftime("%Y%m%d"), "response": "json"})
                    quote_payload = fetch_json(f"{TWSE_WEB}/afterTrading/STOCK_DAY_ALL?{quote_params}")
                    quote_rows = [row for _, row in twse_tables(quote_payload)]
                    quotes = parse_quotes(quote_rows, "上市", errors, default_date=market_date, industry_by_code=industry_by_code)
                except (HTTPError, URLError, TimeoutError, ValueError) as exc:
                    errors.append({"source": "TWSE 上市收盤行情", "message": str(exc)[:220]})
            return index, sectors, quotes
    errors.append({"source": "TWSE 指數", "message": "最近 10 個日曆日內沒有取得可辨識的官方指數資料。"})
    return None, [], []


def fetch_tpex_index(errors):
    try:
        rows = fetch_json(f"{TPEX_OPEN}/tpex_index")
        if not isinstance(rows, list) or not rows:
            raise ValueError("櫃買中心指數回傳空資料")
        prepared = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            row_date = normalize_date(find_value(row, "Date", "資料日期", "日期"))
            close = clean_number(find_value(row, "Close", "ClosingIndex", "Closing", "收市", "收盤", "收盤指數", "IndexClose"))
            if row_date and close is not None:
                prepared.append((row_date, close, row))
        prepared.sort(key=lambda item: item[0])
        if not prepared:
            raise ValueError("回傳欄位中沒有可辨識的日期與收盤指數")
        day, close, row = prepared[-1]
        change = clean_number(find_value(row, "Change", "ChangePoints", "Difference", "漲跌", "漲跌點數", "漲跌差"))
        pct = clean_number(find_value(row, "ChangePercent", "ChangePct", "ChangeRate", "漲跌百分比(%)", "漲跌百分比", "漲跌幅"))
        if change is None and len(prepared) > 1:
            previous = prepared[-2][1]
            change = close - previous
            pct = change / previous * 100 if previous else None
        elif pct is None and change is not None and len(prepared) > 1:
            previous = prepared[-2][1]
            pct = change / previous * 100 if previous else None
        return {"date": day, "close": close, "change": change, "changePct": pct, "source": "TPEx tpex_index"}
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError) as exc:
        errors.append({"source": "TPEx 指數", "message": str(exc)[:220]})
        return None


def parse_quotes(rows, market, errors, default_date=None, industry_by_code=None):
    if not isinstance(rows, list):
        errors.append({"source": f"{market} 收盤行情", "message": "回傳格式不是 JSON 陣列。"})
        return []
    result = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        if market == "上市":
            code = str(find_value(row, "Code", "證券代號") or "").strip()
            name = str(find_value(row, "Name", "證券名稱") or "").strip()
            close = clean_number(find_value(row, "ClosingPrice", "收盤價"))
            change = clean_number(find_value(row, "Change", "漲跌價差"))
            direction = str(find_value(row, "漲跌(+/-)", "漲跌方向") or "").strip()
            day = normalize_date(find_value(row, "Date", "日期"))
        else:
            code = str(find_value(row, "SecuritiesCompanyCode", "Code", "證券代號") or "").strip()
            name = str(find_value(row, "CompanyName", "Name", "證券名稱") or "").strip()
            close = clean_number(find_value(row, "Close", "ClosingPrice", "收盤價"))
            change = clean_number(find_value(row, "Change", "漲跌價差"))
            direction = ""
            day = normalize_date(find_value(row, "Date", "日期"))
        if direction in {"-", "－", "▼"} and change is not None:
            change = -abs(change)
        elif direction in {"+", "＋", "▲"} and change is not None:
            change = abs(change)
        if not re.fullmatch(r"\d{4,6}", code) or not name or close is None or close <= 0:
            continue
        if change is not None and abs(change) > close * 2:
            change = None
        previous_close = close - change if change is not None else None
        pct = (change / previous_close * 100) if change is not None and previous_close and previous_close > 0 else None
        result.append({
            "code": code,
            "name": name,
            "market": market,
            "industry": INDUSTRY_BY_CODE.get(code, (industry_by_code or {}).get(code, "")), "marketIndustry": (industry_by_code or {}).get(code, ""),
            "date": day or default_date,
            "close": close,
            "change": change,
            "changePct": pct,
        })
    if not result:
        errors.append({"source": f"{market} 收盤行情", "message": "資料中沒有可辨識的股票收盤價。"})
    return result


def amount_entry(row):
    buy = clean_number(find_value(row, "買進金額", "買進金額(元)", "PurchaseAmount", "買進"))
    sell = clean_number(find_value(row, "賣出金額", "賣出金額(元)", "SaleAmount", "賣出"))
    net = clean_number(find_value(row, "買賣差額", "買賣超金額", "買賣差額(元)", "Net"))
    if buy is None and sell is None and net is None:
        return None
    return {"buy": int(buy or 0), "sell": int(sell or 0), "net": int(net or 0)}


def add_entries(*entries):
    valid = [entry for entry in entries if entry]
    if not valid:
        return None
    return {key: sum(entry[key] for entry in valid) for key in ("buy", "sell", "net")}


def classify_twse_investor(label):
    text = re.sub(r"\s+", "", str(label or ""))
    if "投信" in text:
        return "trust"
    if "外資自營商" in text and "不含" not in text:
        return "foreignDealer"
    if "外資及陸資" in text or "外陸資" in text:
        return "foreign"
    if "自營商" in text and "避險" in text:
        return "dealerHedge"
    if "自營商" in text and ("自行買賣" in text or "自營" in text):
        return "dealerSelf"
    if text == "合計":
        return "total"
    return None


def fetch_twse_amounts(day, errors=None):
    params = urlencode({"dayDate": day.replace("-", ""), "type": "day", "response": "json"})
    try:
        payload = fetch_json(f"{TWSE_WEB}/fund/BFI82U?{params}")
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        if errors is not None:
            errors.append({"source": "TWSE 三大法人買賣金額", "message": str(exc)[:220]})
        return None
    if payload.get("stat") not in {"OK", "ok", "SUCCESS"}:
        return None
    entries = {}
    for _, row in twse_tables(payload):
        category = classify_twse_investor(find_value(row, "項目", "單位名稱", "Investor", "名稱"))
        entry = amount_entry(row)
        if category and entry:
            entries[category] = entry
    # Foreign dealers are included in TWSE's dealer amounts and total, so use
    # the published foreign/mainland row without adding foreign dealers again.
    foreign = entries.get("foreign")
    dealer = add_entries(entries.get("dealerSelf"), entries.get("dealerHedge"))
    if not (foreign or entries.get("trust") or dealer):
        if errors is not None:
            errors.append({"source": "TWSE 三大法人買賣金額", "message": "官方資料欄位無法辨識。"})
        return None
    return {
        "date": normalize_date(payload.get("date")) or day,
        "unit": "元",
        "scope": "上市市場",
        "foreign": foreign,
        "trust": entries.get("trust"),
        "dealer": dealer,
        "total": entries.get("total") or add_entries(foreign, entries.get("trust"), dealer),
        "source": "TWSE BFI82U",
    }


def fetch_twse_institution_stocks(day, errors):
    params = urlencode({"date": day.replace("-", ""), "selectType": "ALLBUT0999", "response": "json"})
    try:
        payload = fetch_json(f"{TWSE_WEB}/fund/T86?{params}")
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        errors.append({"source": "TWSE 三大法人買賣超日報", "message": str(exc)[:220]})
        return []
    if payload.get("stat") not in {"OK", "ok", "SUCCESS"}:
        errors.append({"source": "TWSE 三大法人買賣超日報", "message": str(payload.get("stat") or "官方日報尚未公布")[:220]})
        return []
    result = []
    for _, row in twse_tables(payload):
        code = str(find_value(row, "證券代號", "Code") or "").strip()
        name = str(find_value(row, "證券名稱", "Name") or "").strip()
        if not re.fullmatch(r"\d{4,6}", code) or not name:
            continue
        foreign_net = clean_number(find_value(row, "外陸資買賣超股數(不含外資自營商)")) or 0
        foreign_dealer_net = clean_number(find_value(row, "外資自營商買賣超股數")) or 0
        trust_net = clean_number(find_value(row, "投信買賣超股數")) or 0
        dealer_net = clean_number(find_value(row, "自營商買賣超股數"))
        total_net = clean_number(find_value(row, "三大法人買賣超股數"))
        if dealer_net is None:
            dealer_net = (clean_number(find_value(row, "自營商買賣超股數(自行買賣)")) or 0) + (clean_number(find_value(row, "自營商買賣超股數(避險)")) or 0)
        foreign_net += foreign_dealer_net
        if total_net is None:
            total_net = foreign_net + trust_net + dealer_net
        result.append({
            "code": code, "name": name, "market": "上市", "date": normalize_date(payload.get("date")) or day,
            "foreignNet": int(foreign_net), "trustNet": int(trust_net), "dealerNet": int(dealer_net), "totalNet": int(total_net),
        })
    return result


def normalized_key(value):
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]", "", str(value).casefold())


def tpex_amount_categories(rows, expected_day):
    result = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        row_day = normalize_date(find_value(row, "Date", "資料日期", "日期"))
        if row_day and row_day != expected_day:
            continue
        investor = normalized_key(find_value(row, "Investor", "投資人", "法人"))
        if not investor:
            continue
        if "total" in investor or "合計" in investor:
            category = "total"
        elif "trust" in investor or "投信" in investor:
            category = "trust"
        elif "foreign" in investor or "外資" in investor:
            category = "foreign"
        elif "dealer" in investor or "自營商" in investor:
            category = "dealer"
        else:
            continue
        entry = amount_entry(row)
        if entry:
            result[category] = entry
    return result


def tpex_stock_net(row, category):
    candidates = []
    for key, value in row.items():
        normalized = normalized_key(key)
        if "difference" not in normalized and "買賣超" not in normalized and "買賣差額" not in normalized:
            continue
        if category == "trust" and ("trust" in normalized or "投信" in normalized):
            candidates.append(value)
        elif category == "dealer" and ((normalized.startswith("dealers") and "foreign" not in normalized) or ("自營商" in normalized and "外資" not in normalized)):
            candidates.append(value)
        elif category == "foreign" and (("foreigninvestors" in normalized) or ("外資" in normalized and "自營商" not in normalized)):
            candidates.append(value)
    for value in candidates:
        parsed = clean_number(value)
        if parsed is not None:
            return int(parsed)
    return 0


def fetch_tpex_institutions(expected_day, errors):
    try:
        summary = fetch_json(f"{TPEX_OPEN}/tpex_3insti_summary")
        daily = fetch_json(f"{TPEX_OPEN}/tpex_3insti_daily_trading")
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError) as exc:
        errors.append({"source": "TPEx 三大法人資料", "message": str(exc)[:220]})
        return None, []
    daily_rows = [row for row in daily if isinstance(row, dict)] if isinstance(daily, list) else []
    dated_rows = [row for row in daily_rows if normalize_date(find_value(row, "Date", "資料日期", "日期")) == expected_day]
    if daily_rows and not dated_rows:
        errors.append({"source": "TPEx 三大法人買賣超", "message": f"櫃買法人資料日期與上市市場日期 {expected_day} 不一致，已隱藏不同日資料。"})
    summary_categories = tpex_amount_categories(summary, expected_day)
    stocks = []
    for row in dated_rows:
        code = str(find_value(row, "SecuritiesCompanyCode", "Code", "證券代號") or "").strip()
        name = str(find_value(row, "CompanyName", "Name", "證券名稱") or "").strip()
        if not re.fullmatch(r"\d{4,6}", code) or not name:
            continue
        foreign_net = tpex_stock_net(row, "foreign")
        trust_net = tpex_stock_net(row, "trust")
        dealer_net = tpex_stock_net(row, "dealer")
        stocks.append({
            "code": code, "name": name, "market": "上櫃", "date": expected_day,
            "foreignNet": foreign_net, "trustNet": trust_net, "dealerNet": dealer_net,
            "totalNet": int(clean_number(find_value(row, "TotalDifference", "三大法人買賣超股數")) if clean_number(find_value(row, "TotalDifference", "三大法人買賣超股數")) is not None else foreign_net + trust_net + dealer_net),
        })
    if daily_rows and not stocks:
        errors.append({"source": "TPEx 三大法人買賣超", "message": "櫃買法人資料欄位無法辨識，僅顯示上市市場資料。"})
    if summary_categories:
        amounts = {
            "date": expected_day, "unit": "元", "scope": "上櫃市場",
            "foreign": ({key: summary_categories["total"][key] - summary_categories["trust"][key] - summary_categories["dealer"][key] for key in ("buy", "sell", "net")} if all(summary_categories.get(key) for key in ("total", "trust", "dealer")) else summary_categories.get("foreign")), "trust": summary_categories.get("trust"),
            "dealer": summary_categories.get("dealer"), "total": summary_categories.get("total") or add_entries(*summary_categories.values()),
            "source": "TPEx tpex_3insti_summary",
        }
    else:
        amounts = None
        errors.append({"source": "TPEx 三大法人買賣金額", "message": "櫃買法人金額資料無法辨識。"})
    return amounts, stocks


def fetch_twse_institution_history(latest_day, latest_amounts):
    history = [latest_amounts] if latest_amounts else []
    seen = {latest_day}
    cursor = date.fromisoformat(latest_day)
    for _ in range(45):
        if len(history) >= 20:
            break
        cursor -= timedelta(days=1)
        if cursor.weekday() >= 5:
            continue
        day = cursor.isoformat()
        if day in seen:
            continue
        seen.add(day)
        amounts = fetch_twse_amounts(day)
        if amounts:
            history.append(amounts)
    history.sort(key=lambda item: item["date"])
    return history


def fetch_taifex_night_futures(errors):
    source_url = "https://openapi.taifex.com.tw/v1/DailyMarketReportFut"
    try:
        records = fetch_json(source_url)
        if not isinstance(records, list):
            raise ValueError("期交所每日行情回傳格式無法辨識")
        candidates = []
        for row in records:
            if not isinstance(row, dict):
                continue
            session = re.sub(r"\s+", "", str(find_value(row, "TradingSession", "交易時段") or "")).casefold()
            if session not in {"盤後", "afterhours", "after_hours", "after-hours", "night"}:
                continue
            contract = str(find_value(row, "Contract", "契約", "商品代號") or "").strip().upper()
            month = str(find_value(row, "ContractMonth(Week)", "ContractMonth", "到期月份(週別)", "到期月份") or "").strip()
            month = re.sub(r"\s+", "", month)
            if contract != "TX" or not re.fullmatch(r"\d{6}", month):
                continue
            night_date = normalize_date(find_value(row, "Date", "日期", "交易日期"))
            opening = clean_number(find_value(row, "Open", "開盤價"))
            high = clean_number(find_value(row, "High", "最高價"))
            low = clean_number(find_value(row, "Low", "最低價"))
            last = clean_number(find_value(row, "Last", "最後成交價"))
            change = clean_number(find_value(row, "Change", "漲跌價", "漲跌"))
            change_pct = clean_number(find_value(row, "%", "ChangePercent", "ChangePct", "漲跌%", "漲跌百分比"))
            volume = clean_number(find_value(row, "Volume", "成交量"))
            if not night_date or None in (opening, high, low, last, volume) or volume <= 0:
                continue
            if high < max(opening, last) or low > min(opening, last):
                continue
            candidates.append({
                "date": night_date,
                "session": "盤後",
                "contract": contract,
                "contractMonth": month,
                "open": opening,
                "high": high,
                "low": low,
                "last": last,
                "change": change,
                "changePct": change_pct,
                "volume": int(volume),
                "source": source_url,
                "sessionHours": "15:00–次日05:00",
            })
        if not candidates:
            errors.append({"source": "TAIFEX 台股期貨夜盤", "message": "期交所最新每日行情尚無可辨識的 TX 盤後資料。"})
            return None
        # The most actively traded monthly TX contract is the displayed front-runner.
        candidates.sort(key=lambda item: (-item["volume"], item["contractMonth"]))
        return candidates[0]
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError, AttributeError) as exc:
        errors.append({"source": "TAIFEX 台股期貨夜盤", "message": str(exc)[:220]})
        return None


def main():
    errors = []; industry_by_code = fetch_industry_map(errors)
    taiEX, sectors, twse_quotes = fetch_twse_market(errors, industry_by_code)
    otc_index = fetch_tpex_index(errors)
    night_futures = fetch_taifex_night_futures(errors)
    try:
        tpex_raw = fetch_json(f"{TPEX_OPEN}/tpex_mainboard_daily_close_quotes")
        tpex_quotes = parse_quotes(tpex_raw, "上櫃", errors, industry_by_code=industry_by_code)
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        tpex_quotes = []
        errors.append({"source": "TPEx 上櫃收盤行情", "message": str(exc)[:220]})

    latest_market_date = taiEX["date"] if taiEX else None
    if otc_index and latest_market_date and otc_index["date"] != latest_market_date:
        errors.append({"source": "TPEx 指數", "message": f"櫃買指數日期 {otc_index['date']} 與加權指數日期 {latest_market_date} 不一致，已隱藏不同日資料。"})
        otc_index = None
    if tpex_quotes and latest_market_date:
        tpex_quotes = [row for row in tpex_quotes if row["date"] == latest_market_date]
        if not tpex_quotes:
            errors.append({"source": "TPEx 上櫃收盤行情", "message": f"上櫃個股日期與加權指數日期不同步，已隱藏不同日報價（市場日期 {latest_market_date}）。"})

    if latest_market_date:
        twse_institution_amounts = fetch_twse_amounts(latest_market_date, errors)
        twse_institution_stocks = fetch_twse_institution_stocks(latest_market_date, errors)
        tpex_institution_amounts, tpex_institution_stocks = fetch_tpex_institutions(latest_market_date, errors)
        institution_history = fetch_twse_institution_history(latest_market_date, twse_institution_amounts)
    else:
        twse_institution_amounts = None
        twse_institution_stocks = []
        tpex_institution_amounts = None
        tpex_institution_stocks = []
        institution_history = []
        errors.append({"source": "三大法人", "message": "未取得加權指數日期，無法安全同步法人資料。"})

    institution_stocks = twse_institution_stocks + tpex_institution_stocks
    institution_stocks.sort(key=lambda row: (row["market"], row["code"]))

    quotes = sorted(twse_quotes + tpex_quotes, key=lambda row: (row["market"], row["code"]))
    twse_days = sorted({row["date"] for row in twse_quotes if row["date"]})
    tpex_days = sorted({row["date"] for row in tpex_quotes if row["date"]})
    taiex_history = fetch_twse_taiex_history(latest_market_date, errors)
    taiex_output = ROOT / "data" / "taiex-history.json"
    taiex_output.parent.mkdir(parents=True, exist_ok=True)
    taiex_output.write_text(json.dumps({"stat": "OK", "fields": ["日期", "開盤指數", "最高指數", "最低指數", "收盤指數"], "data": taiex_history}, ensure_ascii=False, indent=2), encoding="utf-8")
    tpex_history = fetch_tpex_index_history(latest_market_date, errors)
    tpex_output = ROOT / "data" / "tpex-index-history.json"
    tpex_output.parent.mkdir(parents=True, exist_ok=True)
    tpex_output.write_text(json.dumps({"stat": "OK", "fields": ["資料日期", "開市", "最高價", "最低價", "收市"], "data": tpex_history}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Index history rows: TWSE {len(taiex_history)}; TPEx {len(tpex_history)}")
    if night_futures:
        print(f"TAIFEX TX after-hours date={night_futures['date']}; contract={night_futures['contractMonth']}; last={night_futures['last']}")
    else:
        print("TAIFEX TX after-hours data unavailable")
    payload = {
        "updatedAt": datetime.now(TZ_TAIPEI).isoformat(timespec="seconds"),
        "indices": {"taiex": taiEX, "tpex": otc_index},
        "futures": {"taiexNight": night_futures},
        "markets": {
            "twse": {"date": twse_days[-1] if twse_days else None, "count": len(twse_quotes)},
            "tpex": {"date": tpex_days[-1] if tpex_days else None, "count": len(tpex_quotes)},
        },
        "quotes": quotes,
        "sectors": sectors,
        "institutions": {
            "date": latest_market_date,
            "stockUnit": "股",
            "amountUnit": "元",
            "markets": {"twse": twse_institution_amounts, "tpex": tpex_institution_amounts},
            "stocks": institution_stocks,
            "history": institution_history,
            "sources": [
                "https://www.twse.com.tw/zh/trading/foreign/t86.html",
                "https://www.twse.com.tw/zh/trading/foreign/bfi82u.html",
                "https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading",
                "https://www.tpex.org.tw/openapi/v1/tpex_3insti_summary",
            "https://openapi.taifex.com.tw/v1/DailyMarketReportFut",
            ],
        },
        "errors": errors,
        "sources": [
            "https://www.twse.com.tw/zh/indices/taiex/MI_5MINS_HIST.html",
            "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=YYYYMMDD&response=json&type=ALLBUT0999",
            "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY_ALL?date=YYYYMMDD&response=json",
            "https://www.tpex.org.tw/openapi/v1/tpex_index",
            "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
            "https://www.twse.com.tw/zh/trading/foreign/t86.html",
            "https://www.twse.com.tw/zh/trading/foreign/bfi82u.html",
            "https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading",
            "https://www.tpex.org.tw/openapi/v1/tpex_3insti_summary",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(quotes)} official closing quotes; TAIEX date={taiEX and taiEX['date']}; listed date={twse_days[-1] if twse_days else None}; OTC index date={otc_index and otc_index['date']}; OTC quote date={tpex_days[-1] if tpex_days else None}; institutional date={latest_market_date}; institutional stock rows={len(institution_stocks)}; errors={len(errors)}")
    for code in ("2330", "3661", "3443", "3035"):
        target = next((row for row in quotes if row["code"] == code), None)
        if target:
            print(f"Verified target {code}: close={target['close']}; change={target['change']}; date={target['date']}; source market={target['market']}")
    for error in errors:
        print(f"Data source unavailable: {error['source']}: {error['message']}")


def fetch_twse_taiex_history(latest_day, errors):
    if not latest_day:
        return []
    latest = date.fromisoformat(latest_day)
    start = latest - timedelta(days=180)
    rows = {}
    year, month = start.year, start.month
    while (year, month) <= (latest.year, latest.month):
        params = urlencode({"response": "json", "date": f"{year}{month:02d}01"})
        try:
            payload = fetch_json(f"https://www.twse.com.tw/indicesReport/MI_5MINS_HIST?{params}")
            if payload.get("stat") == "OK":
                for row in payload.get("data") or []:
                    if not isinstance(row, (list, tuple)) or len(row) < 5:
                        continue
                    day = normalize_date(row[0])
                    values = [clean_number(value) for value in row[1:5]]
                    if day and all(value is not None for value in values):
                        parsed_day = date.fromisoformat(day)
                        if start <= parsed_day <= latest:
                            rows[day] = [day, *values]
        except (HTTPError, URLError, TimeoutError, ValueError, TypeError) as exc:
            errors.append({"source": f"TWSE 加權指數歷史資料 {year}-{month:02d}", "message": str(exc)[:220]})
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    return [rows[day] for day in sorted(rows)]


def fetch_tpex_index_history(latest_day, errors):
    if not latest_day:
        return []
    latest = date.fromisoformat(latest_day)
    start = latest - timedelta(days=180)
    rows = {}
    year, month = start.year, start.month
    while (year, month) <= (latest.year, latest.month):
        params = urlencode({"date": f"{year}/{month:02d}/01", "response": "json"})
        try:
            payload = fetch_json(f"https://www.tpex.org.tw/www/zh-tw/indexInfo/inx?{params}")
            if not isinstance(payload, dict):
                raise ValueError("櫃買指數歷史資料回傳格式無法辨識")
            table = next((item for item in (payload.get("tables") or []) if isinstance(item, dict) and isinstance(item.get("data"), list)), None)
            table_rows = table.get("data", []) if table else payload.get("data", [])
            for row in table_rows if isinstance(table_rows, list) else []:
                if not isinstance(row, (list, tuple)) or len(row) < 5:
                    continue
                day = normalize_date(row[0])
                values = [clean_number(value) for value in row[1:5]]
                if not day or any(value is None for value in values):
                    continue
                parsed_day = date.fromisoformat(day)
                opening, high, low, close = values
                if start <= parsed_day <= latest and high >= max(opening, close) and low <= min(opening, close):
                    rows[day] = [day, opening, high, low, close]
        except (HTTPError, URLError, TimeoutError, ValueError, TypeError, KeyError) as exc:
            errors.append({"source": f"TPEx 櫃買指數歷史資料 {year}-{month:02d}", "message": str(exc)[:220]})
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    if not rows:
        errors.append({"source": "TPEx 櫃買指數歷史資料", "message": "近六個月沒有取得可辨識的官方 OHLC 日線。"})
    return [rows[day] for day in sorted(rows)]


if __name__ == "__main__":
    main()
