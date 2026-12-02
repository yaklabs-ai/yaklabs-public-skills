#!/usr/bin/env python3
"""Build a money-in / money-out dashboard from normalized finance data. Stdlib only.

Usage:
  python3 scripts/build.py DATA_DIR [--out DIR] [--template PATH]

Reads from DATA_DIR:
  transactions.json  required. A list of money movements (see references/data-format.md):
                     {"id", "date": "YYYY-MM-DD", "amount": signed (negative = money out),
                      "vendor", "source", "account", optional "category", "kind", "note", "link", "pending"}
  accounts.json      required. {"company", "currency", "as_of", "start_month", "accounts": [
                      {"name", "type": "bank|savings|investment|card|loan", "balance", optional "opening_balance"}]}
  categories.json    optional. {"categories": {name: kind}, "rules": [...], "display_names": {...},
                      "revenue_categories": [...]}. Bundled defaults are used if missing.
  revenue.json       optional. Recurring revenue snapshot: {"mrr", "active_customers", "trialing", "trial_value", "note"}.

Writes to --out (default DATA_DIR):
  dashboard.html     self-contained, opens offline
  summary.json       everything the dashboard shows, for other tools (a rail app, a report)
  money-context.md   a short plain-text snapshot (cash, burn, runway) to keep in agent memory

Exit code 0 even with warnings; warnings are printed and shown on the dashboard.
"""
import argparse, collections, datetime as dt, json, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
DEFAULT_TEMPLATE = HERE.parent / "assets" / "template.html"

# kind: out = spending, in = money in, transfer = between your own accounts (not spend, not income),
# financing = investor money / loans (changes cash but is not operations), unrealized = paper gains,
# ignore = drop entirely.
DEFAULT_CATEGORIES = {
    "categories": {
        "Payroll & contractors": "out", "Software & SaaS": "out", "AI tools": "out",
        "Compute & infrastructure": "out", "Office": "out", "Travel": "out",
        "Events, merch & meals": "out", "Legal": "out", "Accounting & finance": "out",
        "Marketing": "out", "Hardware & equipment": "out", "Taxes & fees": "out",
        "Other spending": "out", "Needs a label": "out",
        "Customer payments": "in", "Interest": "in", "Other money in": "in",
        "Transfer between our accounts": "transfer", "Card bill payment": "transfer",
        "Payment processor payout": "transfer",
        "Investor money": "financing", "Loan": "financing",
        "Investment gains (not cash yet)": "unrealized",
    },
    "revenue_categories": ["Customer payments"],
    "rules": [],
    "display_names": {},
}
CASH_TYPES = {"bank", "checking", "savings", "investment", "treasury", "cash"}
DEBT_TYPES = {"card", "credit", "loan"}


def load_json(path, default=None):
    if not path.exists():
        if default is not None:
            return default
        sys.exit(f"error: missing {path}")
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as e:
        sys.exit(f"error: {path} is not valid JSON: {e}")


def month_range(a, b):
    y, m = map(int, a.split("-")); out = []
    while f"{y:04d}-{m:02d}" <= b:
        out.append(f"{y:04d}-{m:02d}"); m += 1
        if m == 13: y, m = y + 1, 1
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("data_dir", type=pathlib.Path)
    ap.add_argument("--out", type=pathlib.Path)
    ap.add_argument("--template", type=pathlib.Path, default=DEFAULT_TEMPLATE)
    a = ap.parse_args()
    D = a.data_dir; OUT = a.out or D; OUT.mkdir(parents=True, exist_ok=True)

    tx = load_json(D / "transactions.json")
    if isinstance(tx, dict): tx = tx.get("transactions", [])
    acc = load_json(D / "accounts.json")
    cfg = load_json(D / "categories.json", DEFAULT_CATEGORIES)
    revenue = load_json(D / "revenue.json", {}) or None

    kinds = dict(DEFAULT_CATEGORIES["categories"]); kinds.update(cfg.get("categories", {}))
    rules = cfg.get("rules", [])
    names = cfg.get("display_names", {})
    revenue_cats = cfg.get("revenue_categories", DEFAULT_CATEGORIES["revenue_categories"])
    for r in rules:
        if r.get("category") and r["category"] not in kinds:
            sys.exit(f"error: rule {r} names category {r['category']!r}, which is not in categories")
        if r.get("regex"): r["_re"] = re.compile(r["match"], re.I)

    def rule_for(t, amt):
        for r in rules:
            if r.get("source") and r["source"].lower() != str(t.get("source", "")).lower(): continue
            if r.get("sign") == "out" and amt >= 0: continue
            if r.get("sign") == "in" and amt <= 0: continue
            hay = str(t.get(r.get("field", "vendor")) or t.get("description") or "")
            if (r["_re"].search(hay) if "_re" in r else r["match"].lower() in hay.lower()):
                return r
        return None

    as_of = acc.get("as_of") or dt.date.today().isoformat()
    cur_month = as_of[:7]
    warnings = []

    # ---- dedupe and classify ----
    seen, dupes, rows, ignored = set(), 0, [], 0
    for t in tx:
        tid = t.get("id")
        if tid is not None:
            key = (t.get("source"), tid)
            if key in seen: dupes += 1; continue
            seen.add(key)
        try:
            amt = float(t["amount"]); date = str(t["date"])[:10]; dt.date.fromisoformat(date)
        except (KeyError, ValueError, TypeError):
            warnings.append(f"Skipped a transaction with a missing or bad date/amount: {json.dumps(t)[:120]}"); continue
        raw_vendor = t.get("vendor") or t.get("description") or "(no name)"
        r = None if (t.get("category") or t.get("kind")) else rule_for(t, amt)
        cat = t.get("category") or (r or {}).get("category")
        kind = t.get("kind") or (r or {}).get("kind") or (kinds.get(cat) if cat else None)
        if not cat:
            cat = {"transfer": "Transfer between our accounts", "financing": "Investor money",
                   "unrealized": "Investment gains (not cash yet)", "in": "Other money in"}.get(kind) \
                  or ("Needs a label" if amt < 0 else "Other money in")
        kind = kind or kinds.get(cat) or ("out" if amt < 0 else "in")
        if kind == "ignore": ignored += 1; continue
        # out rows carry positive spend (a refund is negative spend); everything else keeps its cash sign
        value = -amt if kind == "out" else amt
        rows.append(dict(id=tid, date=date, month=date[:7], source=t.get("source", ""), account=t.get("account", ""),
                         vendor=names.get(raw_vendor, raw_vendor), kind=kind, category=cat, amount=round(value, 2),
                         raw=amt, note=t.get("note", ""), link=t.get("link", ""), pending=bool(t.get("pending"))))
    if dupes: warnings.append(f"Dropped {dupes} duplicate transactions (same source and id).")

    start = acc.get("start_month") or (min(r["month"] for r in rows) if rows else cur_month)
    in_window = [r for r in rows if start <= r["month"] <= cur_month]
    later = len([r for r in rows if r["month"] > cur_month])
    if later: warnings.append(f"{later} transactions are dated after as_of ({as_of}) and are left out.")
    rows_all, rows = rows, sorted(in_window, key=lambda r: r["date"], reverse=True)
    months = month_range(start, cur_month)

    def by(kind):
        out = collections.defaultdict(lambda: collections.defaultdict(float))
        for r in rows:
            if r["kind"] == kind: out[r["month"]][r["category"]] += r["amount"]
        return {m: {k: round(v, 2) for k, v in d.items()} for m, d in out.items()}

    out_by, in_by, fin_by = by("out"), by("in"), by("financing")
    cat_totals = collections.Counter()
    vend = collections.defaultdict(lambda: [0.0, 0])
    for r in rows:
        if r["kind"] == "out":
            cat_totals[r["category"]] += r["amount"]
            v = vend[(r["vendor"], r["category"], r["source"])]; v[0] += r["amount"]; v[1] += 1
    vendors = sorted(([k[0], k[1], k[2], round(v[0], 2), v[1]] for k, v in vend.items()), key=lambda x: -x[3])

    # ---- cash and reconciliation ----
    accounts = acc.get("accounts", [])
    cash_accts, debt_accts, checks = [], [], []
    for x in accounts:
        typ = str(x.get("type", "bank")).lower()
        bal = float(x.get("balance", 0))
        counts = x.get("counts_as_cash", typ in CASH_TYPES)
        (cash_accts if counts else debt_accts if typ in DEBT_TYPES else []).append({"name": x["name"], "type": typ, "balance": bal})
        if "opening_balance" in x:
            od = x.get("opening_date", "0000-00-00")
            moved = sum(r["raw"] for r in rows_all if r["account"] == x["name"] and r["date"] > od and not r["pending"])
            expect = round(float(x["opening_balance"]) + moved, 2)
            ok = abs(expect - bal) < 0.01
            checks.append({"account": x["name"], "ok": ok, "expected": expect, "balance": bal})
            if not ok:
                warnings.append(f"{x['name']}: transactions add up to {expect:,.2f} but the balance is {bal:,.2f} "
                                f"(off by {bal - expect:,.2f}). Something is missing or counted twice.")
    if not accounts: warnings.append("No accounts in accounts.json, so cash on hand is 0 and runway is unknown.")
    cash_total = round(sum(x["balance"] for x in cash_accts), 2)
    owed = round(-sum(x["balance"] for x in debt_accts), 2)

    sym = {"USD": "$", "EUR": "€", "GBP": "£", "CAD": "CA$", "AUD": "A$"}.get(acc.get("currency", "USD"), acc.get("currency", "USD") + " ")
    money = lambda n: ("-" if n < 0 else "") + sym + f"{abs(n):,.0f}"
    needs = [r for r in rows if r["category"] == "Needs a label"]
    if needs:
        warnings.append(f"{len(needs)} payment{'s' if len(needs) != 1 else ''} ({money(sum(r['amount'] for r in needs))}) "
                        f"{'need' if len(needs) != 1 else 'needs'} a category: add a rule to categories.json.")

    full = [m for m in months if m < cur_month]
    last_full = full[-1] if full else cur_month
    outM = lambda m: sum(out_by.get(m, {}).values())
    inM = lambda m: sum(in_by.get(m, {}).values())
    net_last = outM(last_full) - inM(last_full)
    recent = full[-3:] or [cur_month]
    net_avg = sum(outM(m) - inM(m) for m in recent) / len(recent)
    runway = (cash_total / net_last) if net_last > 0 else None

    summary = dict(
        title=acc.get("title") or f"{acc.get('company', 'Company')} money", company=acc.get("company", ""),
        currency=acc.get("currency", "USD"), generated=dt.datetime.now().strftime("%a %b %-d, %-I:%M %p"),
        today=as_of, current_month=cur_month, months=months, last_full_month=last_full,
        out_by=out_by, in_by=in_by, fin_by=fin_by, cat_totals=dict(cat_totals.most_common()), vendors=vendors,
        cash={"total": cash_total, "accounts": cash_accts, "owed": owed, "debt_accounts": debt_accts},
        revenue_categories=revenue_cats, revenue=revenue, checks=checks, warnings=warnings,
        sources=sorted({r["source"] for r in rows if r["source"]}),
        rows=[{k: v for k, v in r.items() if k != "raw"} for r in rows],
    )
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))

    tpl = a.template.read_text()
    if "/*__DATA__*/null" not in tpl: sys.exit(f"error: {a.template} has no /*__DATA__*/null placeholder")
    # </ inside a JSON string would close the <script> tag early
    (OUT / "dashboard.html").write_text(tpl.replace("/*__DATA__*/null", json.dumps(summary).replace("</", "<\\/")))

    # ---- context snapshot for agent memory ----
    mname = lambda m: dt.date(int(m[:4]), int(m[5:]), 1).strftime("%B %Y")
    if runway is None:
        rw = "not burning cash: money in covered money out last month"
    else:
        y, mo = map(int, as_of[:7].split("-")); mo += int(runway); y += (mo - 1) // 12; mo = (mo - 1) % 12 + 1
        rw = f"{runway:.0f} months at last month's net burn (cash runs out around {dt.date(y, mo, 1):%B %Y})"
    top = sorted(out_by.get(last_full, {}).items(), key=lambda x: -x[1])[:5]
    ctx = [
        f"# {summary['title']}: snapshot",
        "",
        f"Refreshed {summary['generated']}, data as of {as_of}. Dashboard: {(OUT / 'dashboard.html').resolve()}",
        "",
        f"- Cash on hand: {money(cash_total)} (" + ", ".join(f"{x['name']} {money(x['balance'])}" for x in cash_accts) + ")"
        + (f"; owed on cards and loans: {money(owed)}" if debt_accts else ""),
        f"- {mname(last_full)}: {money(outM(last_full))} out, {money(inM(last_full))} in, net burn {money(net_last)}",
        f"- Average net burn, last {len(recent)} full months: {money(net_avg)} a month",
        f"- Runway: {rw}",
        f"- {mname(cur_month)} so far: {money(outM(cur_month))} out, {money(inM(cur_month))} in",
        f"- Biggest costs in {mname(last_full)}: " + (", ".join(f"{c} {money(v)}" for c, v in top) or "none"),
    ]
    if revenue and revenue.get("mrr") is not None: ctx.append(f"- Recurring revenue: {money(revenue['mrr'])} a month")
    ctx.append(f"- Reconciliation: " + ("; ".join(f"{c['account']} {'matches' if c['ok'] else 'DOES NOT match'}" for c in checks) or "not checked (no opening_balance in accounts.json)"))
    if warnings: ctx += ["", "Warnings:"] + [f"- {w}" for w in warnings]
    ctx += ["", "Spend excludes transfers between own accounts, card bill payments and investor money. Private: do not share these figures without asking."]
    (OUT / "money-context.md").write_text("\n".join(ctx) + "\n")

    # ---- console ----
    for m in months:
        print(f"{m}  out {outM(m):>12,.0f}  in {inM(m):>12,.0f}")
    print(f"cash {cash_total:,.2f}  last full month {last_full}  net burn {net_last:,.0f}  runway "
          + (f"{runway:.1f} months" if runway else "n/a (not burning)"))
    for c in checks: print(f"reconcile {c['account']}: {'OK' if c['ok'] else 'MISMATCH'} (expected {c['expected']:,.2f}, balance {c['balance']:,.2f})")
    for w in warnings: print("warning:", w)
    print(f"wrote {OUT / 'dashboard.html'}, {OUT / 'summary.json'}, {OUT / 'money-context.md'}")


if __name__ == "__main__":
    main()
