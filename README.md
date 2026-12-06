# Crediq Credit Ops for Jira (`crediq-forge`)

> **Built on Atlassian Forge for Codegeist 2026** — *Apps for Specialized Industries (Finance)*
> Bonus Categories: **Best Agents (Rovo)** · **Best App with Atlassian MCP** · **Best Marketplace Published App**

**Crediq Credit Ops for Jira** connects Jira, Rovo, and MCP clients directly to the live **Crediq Core Lending Engine** (`https://crediq.id`), bringing real-time credit account telemetry, repayment schedules, double-entry General Ledger reconciliation, and audited servicing actions into the workflow where Risk, Operations, and Finance teams already collaborate.

## Features & Forge Modules

| Forge Module | Purpose |
|---|---|
| `jira:issuePanel` (**Crediq Loan Context**) | Link any Jira ticket to a live Crediq Credit Account. Inspect principal, outstanding balance, DPD, amortization schedule, and run **Disburse**, **Freeze/Unfreeze**, **Record Payment**, or **Restructure** — with automatic ADF audit comments posted back to the Jira issue. |
| `jira:projectPage` (**Crediq Portfolio & GL**) | Live portfolio KPIs, **Double-Entry GL Reconciliation** (`GET /api/v1/reconciliation` — `Σ DR === Σ CR`), liquidity headroom (`GET /api/v1/funding`), and 1-click **Create Jira Ticket** escalation for any account. |
| `jira:adminPage` (**Crediq Core Settings**) | Securely configure Base URL (`https://crediq.id`), Tenant Company ID, and Operator credentials in Forge encrypted secret storage, with 1-click **Verify Connection**. |
| `rovo:agent` (**Crediq Risk & Ledger Analyst**) | Natural-language Rovo Agent grounded in 6 live Crediq actions (account inspection, delinquent triage, GL drift check, deterministic tenor simulation, freeze/unfreeze, restructure). |
| `rovo:mcp` (**Crediq MCP Server**) | Exposes all 6 Crediq actions as Model Context Protocol (MCP) tools for Rovo Studio and external MCP clients. |

## Quick Start

```bash
npm install
npm run typecheck
npm test

# Authenticate & register your Forge app
forge login
forge register

# Deploy & install on your Jira Cloud developer site
forge deploy
forge install --product jira
```

## Judge Testing Guide

1. Install the app via the Forge distribution link (**Start sharing your app**).
2. Open **Jira Settings → Apps → Crediq Core Settings**, enter the live endpoint `https://crediq.id` and demo operator credentials provided in the Devpost submission notes, then click **Save Settings** → **Verify Connection**.
3. Open any Jira project → **Crediq Portfolio & GL** to view live credit accounts, double-entry GL balance (`BALANCED`, `0.0000` drift), and click **Create Jira Ticket** on any account.
4. Open the created ticket → **Crediq Loan Context** panel to inspect the live schedule and test **Freeze / Unfreeze** or **Record Payment** — observe the automatic `[Crediq Core Audit]` comment posted to the issue.
5. Open **Rovo** → select **Crediq Risk & Ledger Analyst** and try any conversation starter.
