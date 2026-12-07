# Crediq Credit Ops for Jira, Confluence & Rovo (`crediq-forge`)

> **Built on Atlassian Forge (`v2.11`) for Codegeist 2026** — *Apps for Specialized Industries (Finance)*
> Bonus Categories: **Best Agents — Rovo** (`rovo:agent` *Crediq Credit Ops Analyst*) · **Best App with Atlassian MCP** (`rovo:mcp` exposing 8 live tools + [`SKILL.md`](./SKILL.md))

**Crediq Credit Ops** connects **Jira**, **Confluence**, **Rovo**, and **Atlassian MCP (`rovo:mcp`)** directly to the live **Crediq Core Lending Engine** (`https://crediq.id`), turning Jira into an audited, bi-directional Credit Operations & Double-Entry GL Governance command center with `0.0000` ledger drift.

---

## Architecture

```
Atlassian Surfaces                 Atlassian Forge (v2.11 · UI Kit 2)         Crediq Core Engine (crediq.id)
─────────────────────────────      ───────────────────────────────────        ────────────────────────────────
• Jira Project Page & Issue Panel  • 10 Forge Module Types (nodejs22.x)       • Go + PostgreSQL Core Banking
• Jira Admin & Confluence Settings ⇄ • Encrypted Secret Storage               ⇄ • Double-Entry GL (0.0000 Drift)
• Confluence Live GL Audit Macro   • Hourly Watchdog & Issue Trigger          • Waterfall Repayment & OJK Cap
• Rovo Credit Ops Analyst Agent    • rovo:mcp Server (8 Reusable Tools)       • Multi-Tenant UUIDv4 Isolation
```

---

## Full Feature Matrix (10 Forge Module Types)

| Forge Module | Capabilities |
|---|---|
| **`jira:projectPage`** (*Crediq Portfolio & GL*) | • **Action Queue**: Highlights frozen, pending, overdue loans & GL drift with 1-click filter shortcuts.<br>• **Tab 1 — Portfolio & GL**: Equal-height ADS KPI cards, `GL BALANCED · 0.0000 DRIFT` badge, Liquidity Facility `ProgressBar`, compact status filters with counts, live search, native pagination, **status-aware actions** (`Review & Disburse`, `Review Freeze`, `Escalate Collection`, `Open Servicing Ticket`, `Audit Ticket`), and **duplicate-ticket prevention** (`Open KAN-x`).<br>• **Tab 2 — General Ledger Journals**: Live auditable double-entry DR/CR lines (`GET /api/v1/journal-entries`).<br>• **Tab 3 — Loan Tenor Simulator**: Live stateless comparison (`POST /public/v1/compare-tenors`) with a **native ADS `BarChart`**. |
| **`jira:issuePanel`** (*Crediq Loan Context*) | • Auto-detects 26-char Crediq ULIDs from ticket title/description, links existing accounts, or **creates a new pending loan application** directly from Jira.<br>• Live Principal, Outstanding, Paid Principal, DPD, `Principal Recovery` progress bar, and paginated repayment schedule.<br>• **Contextual Next-Step guidance banner** per loan state, quick-fill payment helpers (`Fill Next Installment`, `Fill Full Balance`), and **2-step inline confirmations** for **Disburse Loan** and **Early Settle** (+ checkbox confirmation for **Write-Off**).<br>• Bi-directional Jira sync: auto-transitions workflow (`In Progress` / `Done`), posts `[Crediq Core Audit]` ADF comments, and syncs JQL labels. |
| **`jira:adminPage`** & **`confluence:globalSettings`** | • Encrypted secret storage (`storage.setSecret`) for Crediq credentials.<br>• 1-click **Save & Test Connection** (auto-resolves Tenant UUIDv4 + verifies `/health` & GL).<br>• **Hourly GL & Overdue Watchdog** target project configuration + **Run Check Now** trigger. |
| **`trigger`** (`avi:jira:updated:issue`) | • **Bi-Directional Ledger Guardrail**: Whenever a linked Jira issue is moved to `Done`, verifies live account state + GL balance and posts `[Crediq Verified]` or a `[Crediq Guardrail]` warning. |
| **`scheduledTrigger`** (`interval: hour`) | • **Autonomous GL Drift & Delinquency Watchdog**: Checks live trial balance & overdue accounts every hour and auto-creates deduplicated Jira alert tickets tagged `crediq-gl-drift` / `crediq-overdue`. |
| **`macro`** (*Crediq Live GL & Portfolio Snapshot*) | • Embeds live Double-Entry GL reconciliation (`BALANCED · 0.0000 DRIFT`), `Last synced` timestamp, equal-height KPIs, and Liquidity Facilities directly onto **Confluence** Risk Committee & Audit pages. |
| **`rovo:agent`** (*Crediq Credit Ops Analyst*) | • Native Rovo Chat agent grounded in 5 live read-only Crediq actions (`list-credit-accounts`, `get-account-details`, `check-gl-reconciliation`, `list-journal-entries`, `simulate-loan-tenors`). |
| **`rovo:mcp`** + **8 Reusable `action` Tools** | • Exposes `list-credit-accounts`, `get-account-details`, `originate-credit-account`, `check-gl-reconciliation`, `list-journal-entries`, `simulate-loan-tenors`, `toggle-account-freeze`, and `restructure-credit-account` over Model Context Protocol (MCP), paired with [`SKILL.md`](./SKILL.md). |

---

## JQL-Native Ledger Queries

Every linked ticket automatically syncs its live Crediq state label so Risk & Ops teams can build native Jira Filters, Queues, and SLAs:

```jql
labels = crediq-frozen
labels = crediq-overdue ORDER BY updated DESC
labels = crediq-gl-drift
```

---

## Local Development & Deployment

```bash
npm install
npm run typecheck
npm test

forge login
forge lint
forge deploy -e development
forge deploy -e production
forge install --product jira --site <your-site>.atlassian.net
forge install --product confluence --site <your-site>.atlassian.net
```
