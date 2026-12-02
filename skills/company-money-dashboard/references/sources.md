# Pulling from common sources

Prefer an official MCP server, then the vendor's REST API with a read-only token (kept in the OS
keychain), then a CSV export plus `scripts/import_csv.py`. Vendors add and change MCP servers
often: check the vendor's developer docs before assuming one exists or does not. The notes
below were current in late 2026.

Whatever the route, save each raw pull to `raw/` before normalizing, page until the source is
exhausted, and keep the source's own transaction id.

## Banks

- **Mercury**: official hosted MCP server (`mcp.mercury.com`, beta) and a REST API with
  read-only tokens. Pull accounts (balances) and transactions per account.
- **Brex** (bank and cards): official MCP server (beta, an admin must enable it) and REST API.
- **Rho**: REST API with a read-only token (accounts, transactions). Its MCP sign-in only works
  with pre-registered clients, so most agents use the API.
- **Others** (Chase, SVB, Wells, local banks): usually CSV export from the web app. Some
  aggregators (Plaid and similar) offer APIs, but they need a developer account; for one company
  a monthly or weekly CSV is simpler.

Traps: the same money appears twice when you also pull the card or the payment processor. Mark
card bill payments, transfers to the card's funding account, processor payouts and moves
between your own accounts as `transfer`. Treasury/money-market sweeps are transfers; the interest
is money in. A sweep account may report market-value changes: kind `unrealized`.

## Corporate cards and reimbursements

- **Ramp**: official MCP server and REST API. Pull card transactions across the whole business
  and paid reimbursements. Reimbursements are real spend that never touch the card, and they
  are paid from the Ramp funding the bank already sent as a transfer, so they count only here.
- **Brex** cards: as above.
- **Amex and bank-issued cards**: CSV export. Some (Amex among them) export purchases as positive numbers: use
  `--negate`.

Traps: drop declined transactions. Pending charges may later post with a new id: pull with
enough overlap and dedupe on the posted id, or leave pending out. A merchant category from the
card is a useful fallback rule, but the person's own labels win.

## Billing

- **Stripe**: official MCP server and REST API (use a restricted, read-only key). For money in,
  balance transactions are the cleanest view: charges, refunds, fees, and payouts in one list.
  For a recurring-revenue snapshot, list subscriptions by status and sum price times quantity.
- **Paddle, Chargebee, Lemon Squeezy**: REST APIs; same idea.

Traps: count customer payments once. If you pull Stripe charges, the payout arriving in the bank
is a transfer, not income. If you skip Stripe and only use the bank, the payout is the money in
(net of fees). Payments by your own team (test purchases) are not customer revenue. Refunds and
disputes reduce money in.

## Accounting

- **Xero**: official MCP server (self-hosted, plus a remote server) and API.
- **QuickBooks Online**: official MCP server and API.

A ledger that is kept up to date is already categorized and already free of double counting:
you can build the whole dashboard from its bank and card transactions and use its accounts as
categories. If the books lag (common at small companies), pull the bank and cards directly and
use the ledger only to check categories.

## Payroll

Gusto, Rippling, Justworks and similar show as one bank debit per pay run (often net pay, taxes and
benefits on separate days). That is enough for burn. Per-person cost needs the provider's
reports and is not covered by this skill.
