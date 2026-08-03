#!/usr/bin/env python3
"""Convert rental bank statements / CSV files into the app's import format.

Usage:
    python import_helper.py                     # scan data/ folder
    python import_helper.py path/to/file.csv    # convert one file
    python import_helper.py path/to/file.xlsx   # convert one Excel file

Output is written to data/normalized_import.csv, which can be imported
into the web app with "导入文件".
"""

from __future__ import annotations

import csv
import re
import sys
from datetime import date, datetime
from pathlib import Path

OUTPUT_HEADERS = [
    "date",
    "property",
    "category",
    "amount",
    "interest_amount",
    "interest_deductible_pct",
    "payee",
    "description",
]

CATEGORY_ALIASES = {
    "rent": ["rent", "rental", "租金", "出租", "income"],
    "rates": ["rates", "council", "地税", "city council"],
    "insurance": ["insurance", "保险"],
    "repairs": ["repair", "repairs", "maintenance", "维修", "维护", "handyman"],
    "loan_repayment": ["loan", "mortgage", "interest", "利息", "贷款", "还款"],
    "other_deductible": ["expense", "deductible", "支出", "费用"],
    "non_deductible": ["principal", "capital", "本金", "装修", "improvement"],
}


def normalize_header(value: str) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]", "", str(value or "").lower())


def detect_column(headers: list[str], keywords: list[str]) -> int:
    normalized = [normalize_header(h) for h in headers]
    for i, header in enumerate(normalized):
        if any(keyword in header for keyword in keywords):
            return i
    return -1


def parse_amount(value: object) -> float:
    raw = str(value or "").replace("$", "").replace(",", "").replace(" ", "").strip()
    if raw.startswith("(") and raw.endswith(")"):
        raw = "-" + raw[1:-1]
    try:
        return float(raw)
    except ValueError:
        return 0.0


def parse_date(value: object) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    iso_match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", raw)
    if iso_match:
        try:
            datetime(int(iso_match.group(1)), int(iso_match.group(2)), int(iso_match.group(3)))
            return raw
        except ValueError:
            return ""
    parts_match = re.fullmatch(r"(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})", raw)
    if not parts_match:
        return ""
    a, b, c = (int(g) for g in parts_match.groups())
    if a >= 1000:
        year, month, day = a, b, c
    elif a > 12:
        day, month, year = a, b, c
    elif b > 12:
        day, month, year = b, a, c
    else:
        day, month, year = a, b, c
    if year < 100:
        year += 2000
    try:
        return datetime(year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return ""


def resolve_category(value: object) -> str:
    raw = re.sub(r"[_\s]+", " ", str(value or "").strip().lower())
    if not raw:
        return ""
    for key, aliases in CATEGORY_ALIASES.items():
        if raw == key.replace("_", " ") or any(alias in raw for alias in aliases):
            return key
    return ""


def guess_category(text: str, income: bool) -> str:
    lower = str(text or "").lower()
    if income:
        return "rent"
    if re.search(r"rates|council|地税", lower):
        return "rates"
    if re.search(r"insurance|保险", lower):
        return "insurance"
    if re.search(r"repair|maintenance|维修|维护|handyman", lower):
        return "repairs"
    if re.search(r"interest|利息", lower):
        return "loan_repayment"
    if re.search(r"mortgage|loan|贷款|还款", lower):
        return "loan_repayment"
    if re.search(r"principal|capital|本金|装修|improvement", lower):
        return "non_deductible"
    return "other_deductible"


def read_rows(path: Path) -> tuple[list[str], list[list[object]]]:
    suffix = path.suffix.lower()
    if suffix == ".csv":
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.reader(handle))
        return rows[0], rows[1:]
    if suffix == ".xlsx":
        try:
            from openpyxl import load_workbook
        except ImportError as exc:
            raise SystemExit("缺少 openpyxl，请先运行：pip install openpyxl") from exc
        workbook = load_workbook(path, read_only=True, data_only=True)
        sheet = workbook[workbook.sheetnames[0]]
        rows = [list(row) for row in sheet.iter_rows(values_only=True)]
        workbook.close()
        return rows[0], rows[1:]
    raise SystemExit(f"不支持的文件类型: {path.suffix}，请使用 CSV 或 XLSX。")


def map_row(row: list[object], columns: dict[str, int]) -> dict:
    date_col = columns.get("date")
    amount_col = columns.get("amount")
    category_col = columns.get("category")
    direction_col = columns.get("direction")
    description_col = columns.get("description")
    property_col = columns.get("property")
    payee_col = columns.get("payee")

    date_value = parse_date(row[date_col]) if date_col >= 0 else ""
    amount_value = parse_amount(row[amount_col]) if amount_col >= 0 else 0.0
    if not date_value or amount_value == 0:
        return {}

    income = amount_value >= 0
    if direction_col >= 0:
        direction = str(row[direction_col] or "").lower()
        if any(word in direction for word in ("debit", "dr", "支出", "付", "-")):
            income = False
        elif any(word in direction for word in ("credit", "cr", "收入", "收", "+")):
            income = True

    description = " ".join(
        str(row[col] or "")
        for col in (description_col, payee_col, property_col)
        if col >= 0
    ).strip()
    category = (
        resolve_category(row[category_col])
        if category_col >= 0
        else ""
    ) or guess_category(description, income)
    property_name = str(row[property_col]).strip() if property_col >= 0 else ""
    payee = str(row[payee_col]).strip() if payee_col >= 0 else ""

    return {
        "date": date_value,
        "property": property_name,
        "category": category,
        "amount": abs(amount_value),
        "interest_amount": abs(amount_value) if category == "loan_repayment" else "",
        "interest_deductible_pct": 100 if category == "loan_repayment" else "",
        "payee": payee,
        "description": description,
    }


def convert_file(path: Path, output_path: Path) -> tuple[int, int]:
    headers, rows = read_rows(path)
    columns = {
        "date": detect_column(headers, ["date", "日期", "transaction", "posted", "value"]),
        "amount": detect_column(headers, ["amount", "金额", "credit", "debit"]),
        "category": detect_column(headers, ["category", "类别", "分类", "class"]),
        "direction": detect_column(headers, ["direction", "type", "收支", "类型", "dr", "cr", "debit", "credit"]),
        "description": detect_column(headers, ["description", "desc", "detail", "narrative", "说明", "摘要", "备注", "memo", "particulars", "reference"]),
        "property": detect_column(headers, ["property", "物业", "address", "地址"]),
        "payee": detect_column(headers, ["payee", "counterparty", "beneficiary", "merchant", "对方", "收款方", "name"]),
    }
    if columns["date"] < 0 or columns["amount"] < 0:
        raise SystemExit(f"{path.name} 缺少日期或金额字段，无法自动识别。")

    converted = [row for row in (map_row(row, columns) for row in rows) if row]
    skipped = len(rows) - len(converted)
    with output_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=OUTPUT_HEADERS, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(converted)
    return len(converted), skipped


def main() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    data_dir = Path(__file__).resolve().parent / "data"
    data_dir.mkdir(exist_ok=True)
    output_path = data_dir / "normalized_import.csv"

    files = [Path(arg) for arg in sys.argv[1:]] if len(sys.argv) > 1 else sorted(data_dir.glob("*.csv")) + sorted(data_dir.glob("*.xlsx"))
    if not files:
        raise SystemExit(f"没有找到文件。请把 CSV/XLSX 放到：{data_dir}")

    total_imported = 0
    total_skipped = 0
    for file_path in files:
        if file_path.resolve() == output_path.resolve():
            continue
        imported, skipped = convert_file(file_path, output_path)
        total_imported += imported
        total_skipped += skipped
        print(f"{file_path.name}: 转换 {imported} 条，跳过 {skipped} 条")

    print(f"\n完成，共转换 {total_imported} 条，跳过 {total_skipped} 条。")
    print(f"结果已写入: {output_path}")


if __name__ == "__main__":
    main()
