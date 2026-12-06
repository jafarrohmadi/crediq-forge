# Crediq Credit Ops for Jira & Confluence (`crediq-forge`)

> **Built on Atlassian Forge for Codegeist 2026** — *Apps for Specialized Industries (Finance)*
> Bonus Categories: **Best App with Atlassian MCP** (`rovo:mcp` exposing 8 live tools + [`SKILL.md`](./SKILL.md)) · **Best Agents — Rovo** (`rovo:agent` *Crediq Credit Ops Analyst*)

**Crediq Credit Ops** connects **Jira**, **Confluence**, and **Atlassian MCP (`rovo:mcp`)** directly to the live **Crediq Core Lending Engine** (`https://crediq.id`), turning Jira into an audited, bi-directional Credit Operations & Double-Entry GL Governance cockpit.

## Full Feature Matrix (Crediq × Atlassian)

| Forge Module | Capabilities |
|---|---|
| **`jira:issuePanel`** (*Crediq Loan Context*) | • Auto-detects 26-char Crediq ULIDs in issue summary/description, or link existing accounts.<br>• **Originate New Loan** (`POST /api/v1/credit-accounts`) directly from a Jira ticket.<br>• Live telemetry (Principal, Outstanding, Paid, DPD, Repayment Schedule).<br>• Full lifecycle actions: **Disburse**, **Freeze/Unfreeze**, **Record Payment**, **Restructure**, **Early Settle**, **Write-Off**.<br>• Auto-posts `[Crediq Core Audit]` ADF comments, **auto-transitions Jira workflow** (`In Progress` / `Done`), and **syncs JQL labels** (`crediq-pending`, `crediq-active`, `crediq-frozen`, `crediq-overdue`, `crediq-closed`, `crediq-written-off`). |
| **`jira:projectPage`** (*Crediq Portfolio & GL*) | • **Tab 1 — Portfolio & GL**: Live KPIs, Double-Entry GL `BALANCED` status, Liquidity Facilities, status filter (`ALL/ACTIVE/PENDING/FROZEN/OVERDUE`), and 1-click **Create Jira Ticket** escalation.<br>• **Tab 2 — General Ledger Journals**: Live double-entry debit/credit journal entries (`GET /api/v1/journal-entries`).<br>• **Tab 3 — Loan Tenor Simulator**: Live stateless comparison (`POST /public/v1/compare-tenors`). |
| **`jira:adminPage`** (*Crediq Core & Watchdog Settings*) | • Encrypted secret storage (`storage.setSecret`) for Crediq operator credentials.<br>• 1-click **Verify Connection (`/health` + GL)**.<br>• Configure **Watchdog Target Jira Project Key** + **Run Watchdog Check Now** button. |
| **`trigger`** (`avi:jira:updated:issue`) | • **Bi-Directional Ledger Guardrail**: When a linked Jira issue is moved to `Done` on the Kanban board, verifies live account state + GL balance and posts `[Crediq Verified]` or `[Crediq Guardrail]` warning. |
| **`scheduledTrigger`** (`interval: hour`) | • **Autonomous GL Drift & Delinquency Watchdog**: Checks live trial balance & overdue accounts every hour and auto-creates deduplicated Jira alert tickets tagged `crediq-gl-drift` / `crediq-overdue`. |
| **`macro`** (*Crediq Live GL & Portfolio Snapshot*) | • Embed live Double-Entry GL reconciliation (`BALANCED · 0.0000 DRIFT`), Liquidity Facilities, and portfolio health directly onto **Confluence** pages (*Monthly Risk Committee* / *Audit Sign-off*). |
| **`rovo:agent`** (*Crediq Credit Ops Analyst*) | • Native Rovo Chat agent grounded in 5 live read-only Crediq actions (`list-credit-accounts`, `get-account-details`, `check-gl-reconciliation`, `list-journal-entries`, `simulate-loan-tenors`). |
| **`rovo:mcp`** + **8 Reusable `action` Tools** | • Exposes `list-credit-accounts`, `get-account-details`, `originate-credit-account`, `check-gl-reconciliation`, `list-journal-entries`, `simulate-loan-tenors`, `toggle-account-freeze`, and `restructure-credit-account` over Model Context Protocol (MCP). |

## JQL-Native Ledger Queries

Because every linked ticket automatically syncs its live Crediq state label, Risk & Ops teams can build native Jira Filters, Dashboards, and SLAs:

```jql
labels = crediq-frozen
labels = crediq-overdue ORDER BY updated DESC
labels = crediq-gl-drift
```

## Quick Start

```bash
npm install
npm run typecheck
npm test

forge login
forge deploy -e development
forge deploy -e production
forge install --product jira --site <your-site>.atlassian.net
forge install --product confluence --site <your-site>.atlassian.net
```
