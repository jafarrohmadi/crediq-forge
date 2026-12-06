import { storage } from '@forge/api';
import {
  compareTenors,
  getAccount,
  getConfig,
  getReconciliation,
  getSchedule,
  listAccounts,
  listFundingSources,
  listJournalEntries,
  originateAccount,
  restructureAccount,
  toggleFreezeAccount,
} from '../services/crediqClient';
import { createEscalationIssue, stateToJiraLabel } from '../services/jiraAudit';

const WATCHDOG_LAST_RUN_KEY = 'crediq:watchdog:last-run';

export interface WatchdogRunSummary {
  ranAt: string;
  projectKey: string;
  glBalanced: boolean;
  glDrift: string;
  accountsChecked: number;
  overdueFound: number;
  ticketsCreated: string[];
  note?: string;
}

/**
 * Shared action handlers backing both Rovo reusable actions and the Atlassian MCP Server (rovo:mcp).
 */

export async function actionListAccounts(payload: { statusFilter?: string } = {}) {
  const res = await listAccounts();
  if (!res.ok || !res.data) {
    return { error: res.error || 'Failed to list credit accounts' };
  }

  const filter = (payload.statusFilter || '').trim().toUpperCase();
  const filtered = filter ? res.data.filter((a) => a.state === filter) : res.data;

  return {
    total: filtered.length,
    accounts: filtered.slice(0, 25).map((a) => ({
      id: a.id,
      borrower: a.borrowerName,
      state: a.state,
      structure: a.repaymentStructure,
      principal_idr: a.principal,
      outstanding_principal_idr: a.eodBalancePrincipal,
      days_past_due: a.daysPastDue,
      interest_rate_percent: a.interestRatePercent,
    })),
  };
}

export async function actionGetAccount(payload: { accountId?: string } = {}) {
  const accountId = (payload.accountId || '').trim();
  if (!accountId) {
    return { error: 'accountId is required' };
  }

  const [accRes, schRes] = await Promise.all([getAccount(accountId), getSchedule(accountId)]);
  if (!accRes.ok || !accRes.data) {
    return { error: accRes.error || `Account ${accountId} not found` };
  }

  return {
    account: accRes.data,
    schedules: schRes.ok && schRes.data ? schRes.data : [],
  };
}

export async function actionCheckGl() {
  const [recRes, fundRes] = await Promise.all([getReconciliation(), listFundingSources()]);

  return {
    reconciliation: recRes.ok
      ? recRes.data
      : { error: recRes.error || 'Unable to fetch GL reconciliation' },
    funding_facilities: fundRes.ok ? fundRes.data : [],
  };
}

export async function actionListJournals(payload: { limit?: number } = {}) {
  const res = await listJournalEntries();
  if (!res.ok || !res.data) {
    return { error: res.error || 'Failed to fetch journal entries' };
  }
  const limit = Math.min(50, Math.max(1, Number(payload.limit || 20)));
  return {
    total: res.data.length,
    journals: res.data.slice(0, limit),
  };
}

export async function actionOriginateAccount(payload: {
  productId?: string;
  borrowerName?: string;
  borrowerEmail?: string;
  principal?: number;
  tenorMonths?: number;
} = {}) {
  const productId = (payload.productId || '').trim();
  const borrowerName = (payload.borrowerName || '').trim();
  const principal = Number(payload.principal || 0);

  if (!productId || !borrowerName || principal <= 0) {
    return { error: 'productId, borrowerName, and principal (> 0) are required' };
  }

  const res = await originateAccount({
    productId,
    borrowerName,
    borrowerEmail: (payload.borrowerEmail || '').trim(),
    principal,
    tenorMonths: Number(payload.tenorMonths || 6),
  });
  if (!res.ok) {
    return { error: res.error || 'Account origination failed' };
  }
  return { ok: true, account: res.data };
}

export async function actionSimulateTenors(payload: {
  principal?: number;
  annualRatePercent?: number;
  interestType?: string;
} = {}) {
  const principal = Number(payload.principal || 0);
  const annualRatePercent = Number(payload.annualRatePercent || 0);
  if (principal <= 0 || annualRatePercent < 0) {
    return { error: 'principal must be > 0 and annualRatePercent must be >= 0' };
  }

  const res = await compareTenors({
    principal,
    annualRatePercent,
    interestType: payload.interestType || 'DECLINING_BALANCE',
    tenors: [3, 6, 12, 24],
  });

  if (!res.ok) {
    return { error: res.error || 'Simulation failed' };
  }
  return res.data;
}

export async function actionToggleFreeze(payload: {
  accountId?: string;
  action?: string;
} = {}) {
  const accountId = (payload.accountId || '').trim();
  const action = (payload.action || '').trim().toLowerCase();
  if (!accountId || (action !== 'freeze' && action !== 'unfreeze')) {
    return { error: 'accountId and action ("freeze" or "unfreeze") are required' };
  }

  const res = await toggleFreezeAccount(accountId, action);
  if (!res.ok) {
    return { error: res.error || `Failed to ${action} account` };
  }
  return { ok: true, accountId, action, result: res.data };
}

export async function actionRestructure(payload: {
  accountId?: string;
  newTenorMonths?: number;
  newAnnualRatePercent?: number;
} = {}) {
  const accountId = (payload.accountId || '').trim();
  const newTenorMonths = Number(payload.newTenorMonths || 0);
  const newAnnualRatePercent = Number(payload.newAnnualRatePercent || 0);

  if (!accountId || newTenorMonths < 1 || newAnnualRatePercent < 0) {
    return {
      error: 'accountId, newTenorMonths (>= 1), and newAnnualRatePercent (>= 0) are required',
    };
  }

  const res = await restructureAccount(accountId, newTenorMonths, newAnnualRatePercent);
  if (!res.ok) {
    return { error: res.error || 'Restructure failed' };
  }
  return {
    ok: true,
    accountId,
    newTenorMonths,
    newAnnualRatePercent,
    result: res.data,
  };
}

export async function getWatchdogLastRun(): Promise<WatchdogRunSummary | null> {
  const saved = (await storage.get(WATCHDOG_LAST_RUN_KEY)) as WatchdogRunSummary | undefined;
  return saved || null;
}

/**
 * Autonomous GL Drift & Delinquency Watchdog.
 * Runs hourly via Forge scheduledTrigger and on-demand from Crediq Core Settings.
 */
export async function runWatchdogCheck(): Promise<WatchdogRunSummary> {
  const cfg = await getConfig();
  const ranAt = new Date().toISOString();
  const ticketsCreated: string[] = [];

  if (!cfg.credentialsConfigured) {
    const summary: WatchdogRunSummary = {
      ranAt,
      projectKey: cfg.watchdogProjectKey,
      glBalanced: true,
      glDrift: '0.0000',
      accountsChecked: 0,
      overdueFound: 0,
      ticketsCreated,
      note: 'Skipped: Crediq operator credentials not configured.',
    };
    await storage.set(WATCHDOG_LAST_RUN_KEY, summary);
    return summary;
  }

  const [recRes, accRes] = await Promise.all([getReconciliation(), listAccounts()]);
  const glBalanced = recRes.ok && recRes.data ? recRes.data.balanced : true;
  const glDrift = recRes.ok && recRes.data ? recRes.data.drift : '0.0000';
  const accounts = accRes.ok && accRes.data ? accRes.data : [];
  const overdueAccounts = accounts.filter(
    (a) => a.state === 'OVERDUE' || a.state === 'DEFAULT' || a.daysPastDue > 0
  );

  const projectKey = cfg.watchdogProjectKey;
  if (projectKey) {
    // 1. Check GL Drift
    if (recRes.ok && recRes.data && !recRes.data.balanced) {
      const todayKey = `crediq:watchdog:gl-drift:${ranAt.slice(0, 10)}`;
      const alreadyAlerted = await storage.get(todayKey);
      if (!alreadyAlerted) {
        const created = await createEscalationIssue({
          projectKey,
          summary: `[Crediq GL DRIFT] Trial balance mismatch (${recRes.data.drift})`,
          description: `Autonomous Watchdog detected a Double-Entry GL drift on ${ranAt}.\nTotal Debits: ${recRes.data.totalDebits}\nTotal Credits: ${recRes.data.totalCredits}\nDrift: ${recRes.data.drift}`,
          labels: ['crediq-gl-drift'],
        });
        if (created.ok && created.issueKey) {
          ticketsCreated.push(created.issueKey);
          await storage.set(todayKey, created.issueKey);
        }
      }
    }

    // 2. Auto-escalate newly overdue/default accounts (deduplicated per account)
    for (const acc of overdueAccounts.slice(0, 5)) {
      const dedupKey = `crediq:watchdog:escalated:${acc.id}`;
      const already = await storage.get(dedupKey);
      if (already) continue;

      const created = await createEscalationIssue({
        projectKey,
        summary: `[Crediq ${acc.state}] DPD ${acc.daysPastDue}d — ${acc.borrowerName} (${acc.id.slice(0, 12)})`,
        description: `Autonomous Delinquency Watchdog flagged account ${acc.id}.\nBorrower: ${acc.borrowerName}\nStatus: ${acc.state}\nDays Past Due: ${acc.daysPastDue}\nOutstanding Principal: Rp ${Math.round(
          acc.eodBalancePrincipal
        ).toLocaleString('id-ID')}`,
        labels: [stateToJiraLabel(acc.state), 'crediq-watchdog'],
      });
      if (created.ok && created.issueKey) {
        ticketsCreated.push(created.issueKey);
        await storage.set(dedupKey, created.issueKey);
        await storage.set(`crediq:issue-link:${created.issueKey}`, acc.id);
      }
    }
  }

  const summary: WatchdogRunSummary = {
    ranAt,
    projectKey,
    glBalanced,
    glDrift,
    accountsChecked: accounts.length,
    overdueFound: overdueAccounts.length,
    ticketsCreated,
    note: projectKey
      ? ticketsCreated.length > 0
        ? `Created ${ticketsCreated.length} alert ticket(s): ${ticketsCreated.join(', ')}`
        : 'All checks healthy — no new escalation tickets required.'
      : 'Checked live core (set Watchdog Project Key to auto-create Jira alerts).',
  };

  await storage.set(WATCHDOG_LAST_RUN_KEY, summary);
  return summary;
}
