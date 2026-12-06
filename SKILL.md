---
name: crediq-credit-ops
description: Operate the Crediq Credit Ops Atlassian MCP server (rovo:mcp) to inspect live credit accounts, verify double-entry General Ledger reconciliation, run deterministic loan tenor simulations, originate accounts, freeze/unfreeze, and restructure loans.
---

# Crediq Credit Ops — Open-Source Agent Skill (`SKILL.md`)

Use this skill with any MCP-compatible AI agent (Rovo Studio, Claude Desktop, Cursor, VS Code, or Antigravity) connected to the **Crediq Core MCP Server** (`rovo:mcp` module in `crediq-forge`).

## Available MCP Tools (8 Deterministic Tools)

| Tool Key | Verb | Purpose |
|---|---|---|
| `list-credit-accounts` | `GET` | List live credit accounts with optional `statusFilter` (`PENDING`, `ACTIVE`, `OVERDUE`, `FROZEN`, `DEFAULT`, `CLOSED`). |
| `get-account-details` | `GET` | Fetch full account telemetry and amortization repayment schedule for a specific `accountId` (26-char ULID). |
| `check-gl-reconciliation` | `GET` | Verify live Double-Entry General Ledger trial balance (`Σ Debits === Σ Credits`, `drift`) and liquidity facility utilization. |
| `list-journal-entries` | `GET` | Inspect recent double-entry GL journal entries with debit and credit lines (`limit`, default 20, max 50). |
| `simulate-loan-tenors` | `GET` | Run stateless deterministic amortization comparisons across 3, 6, 12, and 24 months (`principal`, `annualRatePercent`, `interestType`). |
| `originate-credit-account` | `CREATE` | Originate a new `PENDING` credit account (`productId`, `borrowerName`, `borrowerEmail`, `principal`, `tenorMonths`). |
| `toggle-account-freeze` | `UPDATE` | Freeze (`freeze`) an active account to halt EOD accruals, or unfreeze (`unfreeze`) a frozen account. |
| `restructure-credit-account` | `UPDATE` | Re-amortize an active/overdue account to a new tenor and annual interest rate (`accountId`, `newTenorMonths`, `newAnnualRatePercent`). |

## Operating Rules for AI Agents

1. **Always ground answers in live tool output**: Never invent balances, ULIDs, schedules, or GL totals.
2. **Always check GL health on financial summaries**: When reporting portfolio status, call `check-gl-reconciliation` and explicitly state whether the ledger is `BALANCED` (`0.0000` drift).
3. **Human-in-the-loop before mutations**: Before calling `originate-credit-account`, `toggle-account-freeze`, or `restructure-credit-account`, inspect the current account state via `get-account-details`, summarize the impact, and confirm the exact parameters with the operator.
4. **Format IDR amounts clearly**: Present Rupiah amounts with thousand separators (e.g. `Rp 3,500,000`) and always surface Days Past Due (DPD) when non-zero.
