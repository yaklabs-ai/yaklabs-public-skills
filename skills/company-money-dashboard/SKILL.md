---
name: company-money-dashboard
description: "Build and keep current a private dashboard of a company's money in and money out: cash on hand, monthly spend by category, revenue, burn and runway, pulled from the person's bank, corporate cards, billing (e.g. Stripe) and accounting tools, with transfers, card bill payments and investor money kept out of spend. Use when someone asks 'build me a dashboard of money in and out', 'track our burn', 'how much runway do we have', 'where is our money going', 'set up a finance dashboard', or wants their agent to always know the company's current cash and burn. Also use to refresh or fix an existing one."
---

# Company money dashboard

Turn a company's scattered finance accounts into one local dashboard (cash, money in vs out by
month, spend by category, revenue, runway, every transaction) that refreshes itself every morning,
and keep a short snapshot of the numbers where every later agent session can read it. So "can we
afford this hire?" gets answered from this morning's numbers, not a guess.

Built at Yak Labs for [Bonsai](https://yaklabs.ai), where it runs as a left-rail tab with a 7am
refresh. Nothing here needs Bonsai: any agent with file, shell and tool access can run it.

## Core rules

- **Every dollar lands in exactly one place.** Spend, money in, a move between your own accounts,
  financing, or ignored. The two classic errors are counting the same spend twice and calling
  investor money revenue. See "Double counting" below; check it before showing any number.
- **Real data only from real sources.** Connect the source (MCP server, API, or a CSV the person
  downloads). Never estimate a balance or invent a transaction to fill a gap; say what is missing.
- **Private by default.** The dashboard is a local file. Never upload it, share a link, post a
  figure, or put numbers in a shared repo or channel without the person's explicit go-ahead.
- **Read-only access.** Ask for read-only scopes. This skill never moves money.

## Procedure

### 1. Find the sources

Ask what the company uses, or check what is already connected. Typical set:

| Kind | Examples | What it gives |
| --- | --- | --- |
| Bank | Mercury, Rho, Brex, SVB, Chase | Cash balances, payroll, wires, card bill payments, transfers |
| Corporate cards and reimbursements | Ramp, Brex, Amex, Mercury cards | Card spend, line by line, with merchant |
| Billing | Stripe, Paddle, Chargebee | Customer payments, refunds, fees, subscriptions (MRR) |
| Accounting | QuickBooks, Xero | Already-categorized ledger; good when books are kept up to date |

For each source, in this order of preference: an official MCP server, the vendor's API with a
read-only token, then a CSV export. Connect what is missing now rather than working around it
(in Bonsai, `service_connect` or adding the MCP server; elsewhere, the harness's MCP config).
`references/sources.md` has per-source notes: where the official servers are, what to pull, and
each source's double-counting trap. Store any API token in the OS keychain, never in a file.

Ask for the start month (default: when the main bank account opened, or 6 months back).

### 2. Set up the folder and pull

Make a private folder outside any git repo, e.g. `~/company-money/`:

```
~/company-money/
  raw/                # untouched pulls, one file per source (and per page)
  data/               # normalized inputs for build.py
    transactions.json accounts.json categories.json revenue.json
  normalize.py        # you write this: raw/ -> data/transactions.json + accounts.json
  refresh.sh          # you write this: pull API sources, normalize, build
```

Save every pull to `raw/` first, then write a small `normalize.py` that maps each source's fields
to the common format in `references/data-format.md` (signed amount, negative = money out; date;
vendor; source; account; a stable id). For CSV sources, `scripts/import_csv.py` does this
mapping directly. Page through every API until it is exhausted, and drop declined, failed and
voided items.

`accounts.json` holds each account's current balance from the source (not computed), plus an
`opening_balance` and `opening_date` so the build can reconcile it (step 5).

### 3. Categorize

Copy `assets/sample/categories.json` as a starting point and edit it: rules match a vendor name
(substring or regex, optionally limited to one source or to money in or out); first match wins.

Then apply the double-counting rules before anything else:

- **Card bill payments are transfers.** The bank payment to the card company ("AMEX EPAYMENT",
  "RAMP STATEMENT", "BREX PAYMENT") pays for purchases already counted one by one from the card.
  The card account's "payment received" line is the other side of the same transfer.
- **Moves between your own accounts are transfers**: checking to savings or treasury, bank to the
  card's funding account, payment-processor payouts into the bank (the customer payments were
  already counted in Stripe).
- **Investor money and loans are financing**, not revenue (SAFE, priced round, venture debt,
  founder loans), and repaying a loan is financing, not burn.
- **Treasury or money-market interest is money in**; market-value changes are not cash yet
  (kind `unrealized`).
- **Refunds reduce spend** in the original category; a refund to a customer reduces money in.
- **Your own team paying you** (test purchases, internal top-ups) is not customer revenue: add a
  rule to a separate in-category, and leave it out of `revenue_categories`.

Run `python3 scripts/build.py data` and read the console. Everything unmatched lands in
**Needs a label**. Ask the person only about those vendors, grouped and largest first, in one
short question ("What are these: Summit Event Rentals $1,240, ...?"). Do not guess a category for
a large or ambiguous payment. Add a rule for each answer so it sticks.

### 4. Build the dashboard

```
python3 scripts/build.py ~/company-money/data
```

Writes, next to the data (or to `--out DIR`):

- `dashboard.html`: self-contained, works offline, follows light/dark mode. Tabs: Overview,
  Spending (category by month, vendors), Revenue, Runway (editable what-if: spend growth, a hire,
  revenue growth), All transactions.
- `summary.json`: every figure the dashboard shows, for other tools.
- `money-context.md`: a 10-line plain snapshot (cash, last month in/out, net burn, runway, top
  costs, warnings).

Try it first with the bundled sample: `python3 scripts/build.py assets/sample`.

### 5. Verify, then show

Do not present numbers until these hold:

- The build prints `reconcile <account>: OK` for every account with an opening balance:
  opening balance plus every transaction equals the balance the source reports. A mismatch means
  a missing page, a duplicate, or a pending item; find it rather than explaining it away.
- `Needs a label` is empty or the person has seen what is left.
- Spot-check last full month's total spend against one source the person trusts (the card
  statement, the bank's monthly summary, the books).
- Each transfer pair nets to roughly zero on the Runway tab's "Not counted" table.

Open the dashboard for the person and lead with the story line at the top. Mention any warning
still on the page.

### 6. Offer a daily refresh

Offer to refresh every morning as a scheduled job (Bonsai: a user-owned automation; elsewhere,
cron or the harness's scheduler). The job: pull each source into `raw/` (MCP sources are pulled
by the agent; API and CSV sources by `refresh.sh`), run `normalize.py` and `build.py`, update
the snapshot from step 7, and tell the person only if a warning appears (new Needs a label
items, a reconciliation mismatch, a source that failed to pull). Create it only on their yes.

### 7. Keep the numbers in context

Write the contents of `money-context.md` where later sessions will see it, so any conversation
where money matters starts from current figures:

- Bonsai: a memory note (e.g. `memory://projects/<company>-finances`) whose description says
  when to read it ("Read when cash, burn, runway, spend or a hiring or pricing decision comes
  up"), with the snapshot, where the dashboard and folder live, and the refreshed date.
- Other harnesses: the agent's persistent memory, or a line in the user-level instructions file
  pointing at `~/company-money/data/money-context.md`. Do not put figures in a project file that
  is committed or shared.

The daily job rewrites the snapshot each run and updates the refreshed date, so it never goes
stale silently. Record lasting decisions (a vendor's category, "the retainer is a deposit, not
spend") as rules in `categories.json`, not only in conversation.

### 8. Optional: a tab in the app

If the harness supports local plugins with their own pages (Bonsai does), the dashboard can live
as a left-rail tab that reads `summary.json` on open. Offer it only after the file version works;
do not build it by default. In Bonsai it is a local plugin declaring a hosted app page whose
endpoint returns `summary.json`, rendering the same template code inside the page (inline
scripts in an iframe are blocked by the app's content security policy).

## Files

- `scripts/build.py`: normalized data to `dashboard.html`, `summary.json`, `money-context.md`.
  Stdlib only. `--out`, `--template`.
- `scripts/import_csv.py`: merge a bank or card CSV export into `transactions.json`, with stable
  ids so re-importing an overlapping export does not double count.
- `assets/template.html`: the dashboard. Edit copy or add a tab here.
- `assets/sample/`: an invented company ("Example Labs") with a bank, treasury, card and Stripe
  balance that reconcile exactly, one unlabelled payment, and a recurring-revenue snapshot.
- `references/data-format.md`: the input formats and category kinds.
- `references/sources.md`: how to pull from each common source, and its traps.

## Known gaps

- Payroll providers (Gusto, Rippling, Justworks) show as one bank debit per run; per-person cost needs
  the provider's own report and is out of scope here.
- Multi-currency: one reporting currency per dashboard. Convert other-currency accounts in
  `normalize.py` at the transaction date's rate and say so on the dashboard.
- Accrual accounting: this is a cash view (when money moved), not a P&L. If the person wants
  revenue as earned or expenses as incurred, use their accounting tool's reports instead.
