"""Query the national enterprise publicity system and parse what comes back.

www.gsxt.gov.cn often refuses a datacenter address or asks for a captcha.
This client sends an ordinary browser request. It does not solve verification
challenges. Missing fields stay empty so the page can show 暂无.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Callable

import requests
from bs4 import BeautifulSoup

SOURCE_NAME = "国家企业信用信息公示系统"
SOURCE_HOME = "https://www.gsxt.gov.cn/index.html"
HOSTS = (
    "https://www.gsxt.gov.cn",
    "https://gsxt.amr.gd.gov.cn",
    "https://gd.gsxt.gov.cn",
)
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
)
MSG = {
    "blocked": "公示系统限流，请稍后重试。",
    "captcha": "公示系统要求验证码，这次没有通过，请稍后重试。",
    "timeout": "公示系统没有在时限内响应，请稍后重试。",
    "unavailable": "公示系统暂时打不开，请稍后重试。",
    "challenge": "公示系统只打开了首页，没有返回企业信息。多半是验证码或访问校验拦住了查询，请稍后重试。",
    "empty": "公示系统没有返回与这个名称匹配的市场主体。",
    "bad_query": "请输入企业名称或统一社会信用代码，至少 2 个字。",
}
LABELS = {
    "统一社会信用代码": "credit_code",
    "社会信用代码": "credit_code",
    "企业名称": "name",
    "名称": "name",
    "法定代表人": "legal_person",
    "经营者": "legal_person",
    "投资人": "legal_person",
    "负责人": "legal_person",
    "执行事务合伙人": "legal_person",
    "注册资本": "reg_capital",
    "成立日期": "established",
    "核准日期": "approved",
    "登记状态": "status",
    "经营状态": "status",
    "企业状态": "status",
    "企业类型": "ent_type",
    "类型": "ent_type",
    "登记机关": "reg_authority",
    "住所": "address",
    "营业场所": "address",
    "经营场所": "address",
    "所属地区": "region",
    "经营范围": "scope",
    "企业规模": "scale",
}
CODE_RE = re.compile(r"\b[0-9A-HJ-NPQRTUWXY]{18}\b")
SITE_TITLE = "国家企业信用信息公示系统"


def clean_keyword(keyword: str) -> str:
    text = re.sub(r"[\x00-\x1f]", "", keyword or "")
    return re.sub(r"\s+", " ", text).strip()


def _now() -> str:
    return datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")


def _space(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _blank_company() -> dict:
    return {
        "name": "",
        "status": "",
        "tags": [],
        "legal_person": "",
        "reg_capital": "",
        "established": "",
        "approved": "",
        "credit_code": "",
        "ent_type": "",
        "reg_authority": "",
        "address": "",
        "region": "",
        "scope": "",
        "shareholders": [],
        "personnel": [],
        "source_url": SOURCE_HOME,
        "source_name": SOURCE_NAME,
    }


def _envelope(keyword: str, code: str, results: list | None = None, message: str = "") -> dict:
    return {
        "ok": code == "ok",
        "code": code,
        "message": message if message else ("" if code == "ok" else MSG.get(code, MSG["unavailable"])),
        "source": SOURCE_NAME,
        "source_home": SOURCE_HOME,
        "queried_at": _now(),
        "query": keyword,
        "results": results or [],
    }


def _label_key(label: str) -> str:
    name = _space(label).replace("：", "").replace(":", "")
    if name in ("股东名称", "发起人名称", "姓名"):
        return ""
    return LABELS.get(name, "")


def _table_rows(table) -> list[list[str]]:
    rows = []
    for tr in table.find_all("tr"):
        cells = [_space(cell.get_text(" ", strip=True)) for cell in tr.find_all(["th", "td"])]
        if any(cells):
            rows.append(cells)
    return rows


def _header_index(headers: list[str], words: tuple[str, ...]) -> int | None:
    for index, header in enumerate(headers):
        if any(word in header for word in words):
            return index
    return None


def _people_from_tables(soup) -> tuple[list[dict], list[dict]]:
    shareholders: list[dict] = []
    personnel: list[dict] = []
    for table in soup.find_all("table"):
        rows = _table_rows(table)
        if len(rows) < 2:
            continue
        headers = rows[0]
        joined = "".join(headers)
        if "股东" in joined or "发起人" in joined:
            name_at = _header_index(headers, ("名称", "姓名"))
            ratio_at = _header_index(headers, ("比例", "持股"))
            if name_at is None:
                name_at = 0
            for row in rows[1:]:
                if name_at >= len(row):
                    continue
                name = row[name_at]
                if not name or name in headers or name in ("股东名称", "姓名"):
                    continue
                ratio = row[ratio_at] if ratio_at is not None and ratio_at < len(row) else ""
                shareholders.append({"name": name[:80], "ratio": ratio[:40]})
        elif "职务" in joined:
            name_at = _header_index(headers, ("姓名", "名称"))
            title_at = _header_index(headers, ("职务",))
            if name_at is None:
                continue
            for row in rows[1:]:
                if name_at >= len(row):
                    continue
                name = row[name_at]
                if not name or name in ("姓名", "名称"):
                    continue
                title = row[title_at] if title_at is not None and title_at < len(row) else ""
                personnel.append({"name": name[:80], "title": title[:40]})
    return _dedupe(shareholders, ("name", "ratio"))[:30], _dedupe(personnel, ("name", "title"))[:30]


def _dedupe(rows: list[dict], keys: tuple[str, ...]) -> list[dict]:
    seen = set()
    out = []
    for row in rows:
        mark = tuple(row.get(key, "") for key in keys)
        if not any(mark) or mark in seen:
            continue
        seen.add(mark)
        out.append(row)
    return out


def _apply_labels(company: dict, pairs: list[tuple[str, str]]) -> None:
    for label, value in pairs:
        key = _label_key(label)
        value = _space(value)
        if not key or not value or value in ("—", "-", "暂无", "无"):
            continue
        if key == "credit_code":
            found = CODE_RE.search(value.upper())
            company["credit_code"] = found.group(0) if found else value[:32]
            continue
        if not company.get(key):
            company[key] = value[:1000 if key == "scope" else 120]


def _pairs_from_tables(soup) -> list[tuple[str, str]]:
    pairs = []
    for table in soup.find_all("table"):
        rows = _table_rows(table)
        if not rows:
            continue
        joined = "".join(rows[0])
        if "股东" in joined or "发起人" in joined or "职务" in joined:
            continue
        for row in rows:
            index = 0
            while index + 1 < len(row):
                pairs.append((row[index], row[index + 1]))
                index += 2
    return pairs


def _pairs_from_text(text: str) -> list[tuple[str, str]]:
    pairs = []
    pattern = re.compile(
        r"(统一社会信用代码|社会信用代码|企业名称|法定代表人|经营者|投资人|负责人|"
        r"注册资本|成立日期|核准日期|登记状态|经营状态|企业类型|类型|登记机关|"
        r"住所|营业场所|经营场所|所属地区|企业规模)[:：]\s*([^\n：:]{1,80})"
    )
    for match in pattern.finditer(text):
        pairs.append((match.group(1), match.group(2)))
    scope = re.search(r"经营范围[:：]\s*(.{2,800})", text)
    if scope:
        pairs.append(("经营范围", scope.group(1)))
    return pairs


def _tags_for(company: dict) -> list[str]:
    tags = []
    scale = company.get("scale") or ""
    if "小微" in scale or "微型" in scale:
        tags.append("小微")
    elif "小型" in scale:
        tags.append("小型")
    return tags


def parse_fragment(node) -> dict:
    company = _blank_company()
    text = _space(node.get_text("\n", strip=True))
    _apply_labels(company, _pairs_from_tables(node))
    _apply_labels(company, _pairs_from_text(text))
    if not company["credit_code"]:
        found = CODE_RE.search(text.upper())
        if found:
            company["credit_code"] = found.group(0)
    heading = node.find(["h1", "h2"])
    if heading:
        title = _space(heading.get_text(" ", strip=True))
        if title and title != SITE_TITLE and not company["name"]:
            company["name"] = title[:80]
    shareholders, personnel = _people_from_tables(node)
    company["shareholders"] = shareholders
    company["personnel"] = personnel
    company["tags"] = _tags_for(company)
    if company["name"] == SITE_TITLE:
        company["name"] = ""
    return company


def is_record(company: dict) -> bool:
    code = company.get("credit_code") or ""
    if CODE_RE.fullmatch(code):
        return True
    name = company.get("name") or ""
    if len(name) < 2 or name == SITE_TITLE:
        return False
    return bool(company.get("legal_person") or company.get("status") or company.get("established"))


def parse_companies(html: str) -> list[dict]:
    if not html or html.lstrip()[:1] in "{[":
        return _parse_json_text(html)
    soup = BeautifulSoup(html, "html.parser")
    nodes = soup.select(".search_list_item, .search-result, .result-item")
    found = []
    for node in nodes:
        company = parse_fragment(node)
        if is_record(company):
            found.append(company)
    if found:
        return found[:20]
    company = parse_fragment(soup)
    if is_record(company):
        return [company]
    return []


def _parse_json_text(text: str) -> list[dict]:
    import json

    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        return []
    rows = payload
    if isinstance(payload, dict):
        rows = payload.get("data") or payload.get("list") or payload.get("rows") or []
    if isinstance(rows, dict):
        rows = [rows]
    if not isinstance(rows, list):
        return []
    alias = {
        "entName": "name",
        "name": "name",
        "uniscId": "credit_code",
        "creditCode": "credit_code",
        "legRepName": "legal_person",
        "legalPerson": "legal_person",
        "regCap": "reg_capital",
        "estDate": "established",
        "apprDate": "approved",
        "regState_CN": "status",
        "status": "status",
        "entType_CN": "ent_type",
        "regOrg_CN": "reg_authority",
        "dom": "address",
        "opScope": "scope",
        "region": "region",
    }
    companies = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        company = _blank_company()
        for source, target in alias.items():
            value = row.get(source)
            if value and not company.get(target):
                company[target] = _space(str(value))[:1000 if target == "scope" else 120]
        company["tags"] = _tags_for(company)
        if is_record(company):
            companies.append(company)
    return companies[:20]


def classify_attempt(attempt: dict) -> str:
    if attempt.get("error") == "timeout":
        return "timeout"
    if attempt.get("error"):
        return "unavailable"
    status = int(attempt.get("status") or 0)
    body = attempt.get("body") or ""
    lowered = body.lower()
    if status in (403, 412, 429, 503, 521) or any(
        word in body for word in ("当前IP请求异常", "请求异常", "访问频率", "过于频繁", "访问频繁")
    ) or "__jsl" in lowered or "jsl_clearance" in lowered:
        return "blocked"
    if "geetest" in lowered or "验证码" in body or "captcha" in lowered:
        return "captcha"
    if SITE_TITLE in body and "统一社会信用代码" not in body:
        return "challenge"
    if status and status >= 400:
        return "unavailable"
    return "empty"


def interpret(keyword: str, attempts: list[dict]) -> dict:
    keyword = clean_keyword(keyword)
    if len(keyword) < 2:
        return _envelope(keyword, "bad_query")
    if len(keyword) > 80:
        return _envelope(keyword, "bad_query", message="查询词太长，请缩短后再试。")
    rank = {"ok": 0, "captcha": 1, "challenge": 2, "blocked": 3, "timeout": 4, "unavailable": 5, "empty": 6}
    best_code = "empty"
    best_results: list[dict] = []
    for attempt in attempts:
        companies = []
        status = int(attempt.get("status") or 0)
        if not attempt.get("error") and status and status < 400:
            companies = parse_companies(attempt.get("body") or "")
        if companies:
            url = attempt.get("url") or SOURCE_HOME
            for company in companies:
                company["source_url"] = url
                company["source_name"] = SOURCE_NAME
            if rank["ok"] < rank.get(best_code, 9) or not best_results:
                best_code = "ok"
                best_results = companies
            continue
        code = classify_attempt(attempt)
        if rank.get(code, 9) < rank.get(best_code, 9):
            best_code = code
    if best_code == "ok":
        return _envelope(keyword, "ok", best_results)
    return _envelope(keyword, best_code)


def _fetch_host(session: requests.Session, host: str, keyword: str) -> tuple[list[dict], bool]:
    headers = {"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", "Accept": "text/html,application/json;q=0.9,*/*;q=0.8"}
    tries = []
    try:
        home = session.get(host + "/", headers=headers, timeout=8, allow_redirects=True)
        home_try = {"status": home.status_code, "body": home.text[:400000], "url": home.url, "error": ""}
    except requests.Timeout:
        return [{"status": 0, "body": "", "url": host, "error": "timeout"}], False
    except requests.RequestException:
        return [{"status": 0, "body": "", "url": host, "error": "network"}], False
    tries.append(home_try)
    if classify_attempt(home_try) == "blocked":
        return tries, False
    if parse_companies(home_try["body"]):
        return tries, True
    try:
        search = session.post(
            host + "/corp-query-search-1.html",
            data={"searchword": keyword, "tab": "ent_tab"},
            headers={**headers, "Referer": home.url},
            timeout=8,
            allow_redirects=True,
        )
        search_try = {"status": search.status_code, "body": search.text[:400000], "url": search.url, "error": ""}
    except requests.Timeout:
        tries.append({"status": 0, "body": "", "url": host, "error": "timeout"})
        return tries, False
    except requests.RequestException:
        tries.append({"status": 0, "body": "", "url": host, "error": "network"})
        return tries, False
    tries.append(search_try)
    return tries, bool(parse_companies(search_try["body"]))


def live_attempts(keyword: str) -> list[dict]:
    session = requests.Session()
    attempts = []
    for host in HOSTS:
        tries, hit = _fetch_host(session, host, keyword)
        attempts.extend(tries)
        if hit:
            break
    return attempts


def lookup(keyword: str, transport: Callable[[str], list[dict]] | None = None) -> dict:
    keyword = clean_keyword(keyword)
    if len(keyword) < 2 or len(keyword) > 80:
        return interpret(keyword, [])
    attempts = (transport or live_attempts)(keyword)
    return interpret(keyword, attempts)
