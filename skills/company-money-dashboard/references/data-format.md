# Input formats

`scripts/build.py DATA_DIR` reads these files. Only `transactions.json` and `accounts.json` are
required. See `assets/sample/` for a complete working set.

## transactions.json

A list (or `{"transactions": [...]}`) of every money movement from every source, including
transfers between your own accounts.

```json
{"id": "txn_8f2a", "date": "2026-10-05", "amount": -1240.00, "vendor": "AWS",
 "source": "Card", "account": "Company card", "note": "who / memo", "link": "https://...",
 "pending": false, "category": "optional override", "kind": "optional override"}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `date` | yes | `YYYY-MM-DD`, the date the money moved (or was charged) |
| `amount` | yes | Signed, in the reporting currency. **Negative = money left the account**, positive = money arrived. Card purchases are negative, card refunds positive. |
| `vendor` | yes | Payee or payer as the source names it (`description` also works). `display_names` in categories.json can tidy it. |
| `source` | yes | Short name shown on the dashboard: `Bank`, `Card`, `Stripe`, `Reimbursed` |
| `account` | for reconciliation | Must equal an account `name` in accounts.json for its balance check |
| `id` | recommended | The source's own id. Duplicates with the same `source` and `id` are dropped, so overlapping pulls are safe. |
| `pending` | no | Counted in spend, left out of the balance check (banks report settled balances) |
| `category`, `kind` | no | Set on one transaction to override the rules |
| `note`, `link` | no | Shown in the transactions table (`link` must be http/https) |

## accounts.json

```json
{"company": "Example Labs", "currency": "USD", "as_of": "2026-11-26", "start_month": "2026-06",
 "accounts": [
   {"name": "Checking", "type": "bank", "balance": 990039.05,
    "opening_balance": 400000, "opening_date": "2026-05-31"},
   {"name": "Company card", "type": "card", "balance": -14395.49,
    "opening_balance": 0, "opening_date": "2026-05-31"}]}
```

- `balance` is what the source reports now, not something you compute. Cards and loans are
  negative (what you owe).
- `type`: `bank`, `savings`, `investment`, `treasury`, `cash` count as cash on hand; `card`,
  `credit`, `loan` are shown as owed. Override with `"counts_as_cash": true|false` (e.g. a
  payment processor balance you treat as cash: type `bank`).
- `opening_balance` + `opening_date` turn on reconciliation: opening balance plus every
  non-pending transaction for that account after `opening_date` must equal `balance`. Take the
  opening balance from a statement on or before your first transaction.
- `as_of` is "today" for the dashboard (current month, last 7 days). Set it to the pull date.
- `start_month` hides anything earlier. `title` overrides "<company> money".
- `currency`: one ISO code for everything.

## categories.json

```json
{"categories": {"Payroll & contractors": "out", "Customer payments": "in",
                "Card bill payment": "transfer", "Investor money": "financing"},
 "revenue_categories": ["Customer payments"],
 "rules": [
   {"match": "CARD PAYMENT", "source": "Bank", "category": "Card bill payment"},
   {"match": "^transfer (to|from) ", "regex": true, "category": "Transfer between our accounts"},
   {"match": "", "source": "Stripe", "sign": "in", "category": "Customer payments"},
   {"match": "Gusto", "category": "Payroll & contractors"}],
 "display_names": {"AMZN MKTP US": "Amazon"}}
```

Category kinds:

| Kind | Counts as | Use for |
| --- | --- | --- |
| `out` | Spend (refunds reduce it) | Every operating cost |
| `in` | Money in | Customer payments, interest, grants, other income |
| `transfer` | Neither; shown on Runway tab | Own-account moves, card bill payments, processor payouts |
| `financing` | Neither; shown on Runway tab | Investor money, loans, loan repayments |
| `unrealized` | Neither | Market-value changes not yet cash |
| `ignore` | Dropped entirely | Rare. Anything ignored that really moved cash breaks reconciliation. |

Rules run in order; the first match wins. Fields: `match` (case-insensitive substring, or a
regex with `"regex": true`; `""` matches everything), `field` (`vendor` by default, or `note`,
`account`), `source` (only this source), `sign` (`out` or `in`: only negative or positive
amounts), `category`, optionally `kind`. Unmatched money out becomes **Needs a label**;
unmatched money in becomes **Other money in**. The bundled defaults (in build.py) apply when
there is no categories.json; categories you list are added to them.

`revenue_categories` decides what the "from customers" line counts.

## revenue.json (optional)

A recurring-revenue snapshot from the billing system. Any field may be left out; delete the file
to hide the card.

```json
{"mrr": 17900, "active_customers": 61, "trialing": 14, "trial_value": 2300, "note": "..."}
```
