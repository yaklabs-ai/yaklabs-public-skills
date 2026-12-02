#!/usr/bin/env python3
"""Merge a bank or card CSV export into transactions.json. Stdlib only.

For sources with no API or MCP server: download the CSV from the bank or card website and map its columns.

  python3 scripts/import_csv.py export.csv DATA_DIR --source "Bank" --account "Checking" \
      --date "Date" --vendor "Description" --amount "Amount"

  # Separate debit/credit columns (debits are money out):
  python3 scripts/import_csv.py card.csv DATA_DIR --source Card --account "Company card" \
      --date "Transaction Date" --vendor "Merchant" --debit "Debit" --credit "Credit"

  # A card export where purchases are positive numbers:
  ... --amount "Amount" --negate

Options: --date-format (strptime, default tries ISO, MM/DD/YYYY, DD/MM/YYYY), --note COLUMN, --id COLUMN.
Without --id, each row gets a stable id from a hash of its contents, so re-importing an overlapping export
does not double count (identical rows on the same day get a counter suffix).
"""
import argparse, csv, datetime as dt, hashlib, json, pathlib, re, sys

FORMATS = ["%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%d/%m/%Y", "%d.%m.%Y", "%Y/%m/%d", "%b %d, %Y", "%d %b %Y"]


def parse_date(s, fmt):
    s = s.strip()
    # try the whole cell, then without a trailing time ("2026-11-03 14:02", "2026-11-03T14:02:00Z")
    candidates = [s, s.split("T")[0], s.split(" ")[0]]
    for f in ([fmt] if fmt else FORMATS):
        for c in candidates:
            try:
                return dt.datetime.strptime(c, f).date().isoformat()
            except ValueError:
                continue
    raise ValueError(f"cannot read date {s!r}; pass --date-format")


def parse_amount(s):
    s = (s or "").strip()
    if not s: return 0.0
    neg = s.startswith("(") and s.endswith(")") or s.startswith("-") or s.endswith("-")
    s = re.sub(r"[^\d.,]", "", s)
    if "," in s and "." in s:  # 1,234.56 or 1.234,56
        s = s.replace(",", "") if s.rfind(".") > s.rfind(",") else s.replace(".", "").replace(",", ".")
    elif "," in s and len(s.split(",")[-1]) == 2:
        s = s.replace(",", ".")
    else:
        s = s.replace(",", "")
    v = float(s or 0)
    return -v if neg else v


def main():
    ap = argparse.ArgumentParser(description="Merge a CSV export into transactions.json")
    ap.add_argument("csv", type=pathlib.Path); ap.add_argument("data_dir", type=pathlib.Path)
    ap.add_argument("--source", required=True, help="Where this came from, shown on the dashboard, e.g. Bank, Card")
    ap.add_argument("--account", required=True, help="Account name; must match accounts.json to reconcile")
    ap.add_argument("--date", required=True); ap.add_argument("--vendor", required=True)
    ap.add_argument("--amount"); ap.add_argument("--debit"); ap.add_argument("--credit")
    ap.add_argument("--negate", action="store_true", help="Flip signs (for exports where spend is positive)")
    ap.add_argument("--note"); ap.add_argument("--id"); ap.add_argument("--date-format")
    a = ap.parse_args()
    if not a.amount and not (a.debit or a.credit):
        sys.exit("error: pass --amount, or --debit and/or --credit")

    text = a.csv.read_text(encoding="utf-8-sig")
    rows = list(csv.DictReader(text.splitlines()))
    if not rows: sys.exit(f"error: {a.csv} has no data rows")
    for col in [a.date, a.vendor, a.amount, a.debit, a.credit, a.note, a.id]:
        if col and col not in rows[0]:
            sys.exit(f"error: column {col!r} not in CSV. Columns: {list(rows[0])}")

    out_path = a.data_dir / "transactions.json"
    existing = json.loads(out_path.read_text()) if out_path.exists() else []
    have = {(t.get("source"), t.get("id")) for t in existing}
    added, skipped, counts = 0, 0, {}
    for r in rows:
        if not (r.get(a.date) or "").strip(): continue
        date = parse_date(r[a.date], a.date_format)
        if a.amount:
            amt = parse_amount(r[a.amount])
        else:
            amt = parse_amount(r.get(a.credit, "")) - abs(parse_amount(r.get(a.debit, "")))
        if a.negate: amt = -amt
        vendor = " ".join((r[a.vendor] or "").split())
        if a.id and r.get(a.id):
            tid = str(r[a.id])
        else:
            base = hashlib.sha1(f"{a.account}|{date}|{amt:.2f}|{vendor}".encode()).hexdigest()[:12]
            counts[base] = counts.get(base, 0) + 1
            tid = f"csv_{base}_{counts[base]}"
        if (a.source, tid) in have: skipped += 1; continue
        t = {"id": tid, "date": date, "amount": round(amt, 2), "vendor": vendor, "source": a.source, "account": a.account}
        if a.note and r.get(a.note): t["note"] = r[a.note]
        existing.append(t); have.add((a.source, tid)); added += 1
    existing.sort(key=lambda t: t["date"])
    a.data_dir.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(existing, indent=1))
    print(f"added {added}, skipped {skipped} already present, {len(existing)} total in {out_path}")


if __name__ == "__main__":
    main()
