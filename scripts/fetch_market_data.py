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
}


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


def fetch_twse_index(errors):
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
        for table, row in twse_tables(payload):
            label = str(find_value(row, "指數", "項目") or "").strip()
            title = str(table.get("title") or "")
            close = clean_number(find_value(row, "收盤指數", "收盤", "Close"))
            change = clean_number(find_value(row, "漲跌點數", "漲跌", "Change"))
            change_pct = clean_number(find_value(row, "漲跌百分比", "漲跌幅(%)", "漲跌幅", "ChangePercent"))
            direction = str(find_value(row, "漲跌(+/-)", "漲跌方向") or "").strip()
            if direction in {"-", "－", "▼"} and change is not None:
                change = -abs(change)
            elif direction in {"+", "＋", "▲"} and change is not None:
                change = abs(change)
            if label == "發行量加權股價指數" and close is not None:
                index = {
                    "date": normalize_date(payload.get("date")) or requested.isoformat(),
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
                    "date": normalize_date(payload.get("date")) or requested.isoformat(),
                    "close": close,
                    "change": change,
                    "changePct": change_pct,
                    "source": "TWSE MI_INDEX",
                }
        if index:
            return index, sectors
    errors.append({"source": "TWSE 指數", "message": "最近 10 個日曆日內沒有取得可辨識的官方指數資料。"})
    return None, []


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
        change = clean_number(find_value(row, "Change", "ChangePoints", "漲跌", "漲跌點數"))
        pct = clean_number(find_value(row, "ChangePercent", "ChangePct", "漲跌百分比", "漲跌幅"))
        if change is None and len(prepared) > 1:
            previous = prepared[-2][1]
            change = close - previous
            pct = change / previous * 100 if previous else None
        return {"date": day, "close": close, "change": change, "changePct": pct, "source": "TPEx tpex_index"}
    except (HTTPError, URLError, TimeoutError, ValueError, TypeError) as exc:
        errors.append({"source": "TPEx 指數", "message": str(exc)[:220]})
        return None


def parse_quotes(rows, market, errors):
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
            day = normalize_date(find_value(row, "Date", "日期"))
        else:
            code = str(find_value(row, "SecuritiesCompanyCode", "Code", "證券代號") or "").strip()
            name = str(find_value(row, "CompanyName", "Name", "證券名稱") or "").strip()
            close = clean_number(find_value(row, "Close", "ClosingPrice", "收盤價"))
            change = clean_number(find_value(row, "Change", "漲跌價差"))
            day = normalize_date(find_value(row, "Date", "日期"))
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
            "industry": INDUSTRY_BY_CODE.get(code, ""),
            "date": day,
            "close": close,
            "change": change,
            "changePct": pct,
        })
    if not result:
        errors.append({"source": f"{market} 收盤行情", "message": "資料中沒有可辨識的股票收盤價。"})
    return result


def main():
    errors = []
    taiEX, sectors = fetch_twse_index(errors)
    otc_index = fetch_tpex_index(errors)
    try:
        twse_raw = fetch_json(f"{TWSE_OPEN}/exchangeReport/STOCK_DAY_ALL")
        twse_quotes = parse_quotes(twse_raw, "上市", errors)
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        twse_quotes = []
        errors.append({"source": "TWSE 上市收盤行情", "message": str(exc)[:220]})
    try:
        tpex_raw = fetch_json(f"{TPEX_OPEN}/tpex_mainboard_daily_close_quotes")
        tpex_quotes = parse_quotes(tpex_raw, "上櫃", errors)
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        tpex_quotes = []
        errors.append({"source": "TPEx 上櫃收盤行情", "message": str(exc)[:220]})

    quotes = sorted(twse_quotes + tpex_quotes, key=lambda row: (row["market"], row["code"]))
    twse_days = sorted({row["date"] for row in twse_quotes if row["date"]})
    tpex_days = sorted({row["date"] for row in tpex_quotes if row["date"]})
    payload = {
        "updatedAt": datetime.now(TZ_TAIPEI).isoformat(timespec="seconds"),
        "indices": {"taiex": taiEX, "tpex": otc_index},
        "markets": {
            "twse": {"date": twse_days[-1] if twse_days else None, "count": len(twse_quotes)},
            "tpex": {"date": tpex_days[-1] if tpex_days else None, "count": len(tpex_quotes)},
        },
        "quotes": quotes,
        "sectors": sectors,
        "errors": errors,
        "sources": [
            "https://www.twse.com.tw/zh/indices/taiex/MI_5MINS_HIST.html",
            "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
            "https://www.tpex.org.tw/openapi/v1/tpex_index",
            "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(quotes)} official closing quotes; TAIEX date={taiEX and taiEX['date']}; errors={len(errors)}")
    for error in errors:
        print(f"Data source unavailable: {error['source']}: {error['message']}")


if __name__ == "__main__":
    main()
