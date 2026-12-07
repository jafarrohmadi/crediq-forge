import Resolver from '@forge/resolver';
import { storage } from '@forge/api';
import {
  checkHealth,
  compareTenors,
  disburseAccount,
  earlySettleAccount,
  getAccount,
  getConfig,
  getReconciliation,
  getSchedule,
  listAccounts,
  listFundingSources,
  listJournalEntries,
  listProducts,
  originateAccount,
  recordPayment,
  restructureAccount,
  saveConfig,
  toggleFreezeAccount,
  writeOffAccount,
} from './services/crediqClient';
import {
  createEscalationIssue,
  detectUlidInJiraIssue,
  postJiraAuditComment,
  stateToJiraLabel,
  syncJiraStatusLabel,
  transitionJiraIssue,
} from './services/jiraAudit';
import {
  actionCheckGl,
  actionGetAccount,
  actionListAccounts,
  actionListJournals,
  actionOriginateAccount,
  actionRestructure,
  actionSimulateTenors,
  actionToggleFreeze,
  getWatchdogLastRun,
  runWatchdogCheck,
} from './actions/crediqActions';

const resolver = new Resolver();

const ACCOUNT_TICKETS_KEY = 'crediq:account-tickets';

function issueLinkKey(issueKey: string): string {
  return `crediq:issue-link:${issueKey}`;
}

async function getAccountTicketsMap(): Promise<Record<string, string>> {
  const stored = await storage.get(ACCOUNT_TICKETS_KEY);
  return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
}

async function rememberAccountTicket(accountId: string, issueKey: string): Promise<void> {
  if (!accountId || !issueKey) return;
  const map = await getAccountTicketsMap();
  map[accountId] = issueKey;
  await storage.set(ACCOUNT_TICKETS_KEY, map);
}

async function forgetIssueTicket(issueKey: string): Promise<void> {
  if (!issueKey) return;
  const map = await getAccountTicketsMap();
  let changed = false;
  for (const [accId, key] of Object.entries(map)) {
    if (key === issueKey) {
      delete map[accId];
      changed = true;
    }
  }
  if (changed) {
    await storage.set(ACCOUNT_TICKETS_KEY, map);
  }
}

resolver.define('getConfig', async () => {
  const [cfg, lastWatchdog] = await Promise.all([getConfig(), getWatchdogLastRun()]);
  return { ...cfg, lastWatchdog };
});

resolver.define('saveConfig', async ({ payload }) => {
  const data = payload as {
    baseUrl?: string;
    companyId?: string;
    operatorEmail?: string;
    watchdogProjectKey?: string;
    operatorPasscode?: string;
  };
  return saveConfig({
    baseUrl: data.baseUrl || 'https://crediq.id',
    companyId: data.companyId || '',
    operatorEmail: data.operatorEmail || '',
    watchdogProjectKey: data.watchdogProjectKey,
    operatorPasscode: data.operatorPasscode,
  });
});

resolver.define('verifyConnection', async () => {
  const [health, rec, accounts] = await Promise.all([
    checkHealth(),
    getReconciliation(),
    listAccounts(),
  ]);
  const updatedCfg = await getConfig();
  return {
    healthOk: health.ok,
    healthStatus: health.status,
    authOk: rec.ok || accounts.ok,
    companyId: updatedCfg.companyId,
    reconciliation: rec.ok ? rec.data : null,
    accountCount: accounts.ok && accounts.data ? accounts.data.length : 0,
    error: !health.ok
      ? health.error
      : !rec.ok && !accounts.ok
      ? rec.error || accounts.error
      : undefined,
  };
});

resolver.define('runWatchdogNow', async () => {
  return runWatchdogCheck();
});

resolver.define('getIssueContext', async ({ context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  let linkedAccountId = issueKey
    ? ((await storage.get(issueLinkKey(issueKey))) as string | undefined) || ''
    : '';

  const [accountsRes, productsRes] = await Promise.all([listAccounts(), listProducts()]);
  if (!accountsRes.ok) {
    return {
      issueKey,
      linkedAccountId,
      account: null,
      schedules: [],
      availableAccounts: [],
      products: [],
      error: accountsRes.error,
    };
  }

  const allAccounts = accountsRes.data || [];

  // Auto-detect Crediq ULID in Jira issue summary/description when not yet linked
  if (!linkedAccountId && issueKey) {
    const detected = await detectUlidInJiraIssue(issueKey);
    const matched = detected
      ? allAccounts.find((a) => a.id.toUpperCase() === detected)
      : undefined;
    if (matched) {
      linkedAccountId = matched.id;
      await storage.set(issueLinkKey(issueKey), linkedAccountId);
      await syncJiraStatusLabel(issueKey, matched.state);
    }
  }

  const availableAccounts = allAccounts.slice(0, 30);
  let account = null;
  let schedules: unknown[] = [];
  if (linkedAccountId) {
    const [accRes, schRes] = await Promise.all([
      getAccount(linkedAccountId),
      getSchedule(linkedAccountId),
    ]);
    const listMatch = allAccounts.find((a) => a.id === linkedAccountId);
    if (accRes.ok && accRes.data) {
      account = {
        ...accRes.data,
        repaymentStructure: listMatch?.repaymentStructure || accRes.data.repaymentStructure,
        interestType: listMatch?.interestType || accRes.data.interestType,
        interestRatePercent:
          accRes.data.interestRatePercent > 0
            ? accRes.data.interestRatePercent
            : listMatch?.interestRatePercent || 0,
        principal: accRes.data.principal > 0 ? accRes.data.principal : listMatch?.principal || 0,
        borrowerName:
          accRes.data.borrowerName && accRes.data.borrowerName !== 'Borrower'
            ? accRes.data.borrowerName
            : listMatch?.borrowerName || 'Borrower',
      };
    } else if (listMatch) {
      account = listMatch;
    }
    if (schRes.ok && schRes.data) schedules = schRes.data;
  }

  return {
    issueKey,
    linkedAccountId,
    account,
    schedules,
    availableAccounts,
    products: productsRes.ok && productsRes.data ? productsRes.data : [],
  };
});

resolver.define('linkAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const accountId = String((payload as { accountId?: string }).accountId || '').trim();
  if (!issueKey || !accountId) {
    return { ok: false, error: 'Missing issueKey or accountId' };
  }
  await storage.set(issueLinkKey(issueKey), accountId);
  await rememberAccountTicket(accountId, issueKey);
  const accRes = await getAccount(accountId);
  if (accRes.ok && accRes.data) {
    await syncJiraStatusLabel(issueKey, accRes.data.state);
  }
  return { ok: true, accountId };
});

resolver.define('unlinkAccount', async ({ context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  if (issueKey) {
    await storage.delete(issueLinkKey(issueKey));
    await forgetIssueTicket(issueKey);
  }
  return { ok: true };
});

resolver.define('originateAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const data = payload as {
    productId: string;
    borrowerName: string;
    borrowerEmail: string;
    principal: number;
    tenorMonths?: number;
  };
  const res = await originateAccount({
    productId: data.productId,
    borrowerName: data.borrowerName,
    borrowerEmail: data.borrowerEmail || '',
    principal: Number(data.principal),
    tenorMonths: Number(data.tenorMonths || 6),
  });
  if (res.ok && res.data?.id && issueKey) {
    const newId = res.data.id;
    await storage.set(issueLinkKey(issueKey), newId);
    await rememberAccountTicket(newId, issueKey);
    await syncJiraStatusLabel(issueKey, 'PENDING');
    await postJiraAuditComment(issueKey, `Account Originated (${newId})`, [
      `Account ID: ${newId}`,
      `Borrower: ${data.borrowerName}`,
      `Principal: Rp ${Number(data.principal).toLocaleString('id-ID')}`,
      `Status: PENDING (label crediq-pending synced for JQL)`,
    ]);
  }
  return res;
});

resolver.define('disburseAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const accountId = String((payload as { accountId?: string }).accountId || '').trim();
  const res = await disburseAccount(accountId);
  if (res.ok && issueKey) {
    const [tr] = await Promise.all([
      transitionJiraIssue(issueKey, 'done'),
      syncJiraStatusLabel(issueKey, 'ACTIVE'),
    ]);
    const details = [
      `Account ID: ${accountId}`,
      `Action: POST /api/v1/credit-accounts/${accountId}/disburse`,
      `Result: HTTP ${res.status} — Loan activated & double-entry GL posted.`,
      `JQL Label: crediq-active`,
    ];
    if (tr.transitioned && tr.toStatus) {
      details.push(`Jira Workflow: Auto-transitioned issue to "${tr.toStatus}".`);
    }
    await postJiraAuditComment(issueKey, `Loan Disbursed (${accountId})`, details);
  }
  return res;
});

resolver.define('toggleFreeze', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, action } = payload as { accountId: string; action: 'freeze' | 'unfreeze' };
  const res = await toggleFreezeAccount(accountId, action);
  if (res.ok && issueKey) {
    const nextState = action === 'freeze' ? 'FROZEN' : 'ACTIVE';
    const [tr] = await Promise.all([
      transitionJiraIssue(issueKey, action === 'freeze' ? 'indeterminate' : 'done'),
      syncJiraStatusLabel(issueKey, nextState),
    ]);
    const details = [
      `Account ID: ${accountId}`,
      `Action: PATCH /api/v1/credit-accounts/${accountId}/${action}`,
      `Result: HTTP ${res.status} — ${
        action === 'freeze' ? 'EOD accruals halted.' : 'Account restored to active servicing.'
      }`,
      `JQL Label: ${stateToJiraLabel(nextState)}`,
    ];
    if (tr.transitioned && tr.toStatus) {
      details.push(`Jira Workflow: Auto-transitioned issue to "${tr.toStatus}".`);
    }
    await postJiraAuditComment(
      issueKey,
      `Account ${action === 'freeze' ? 'Frozen' : 'Unfrozen'} (${accountId})`,
      details
    );
  }
  return res;
});

resolver.define('recordPayment', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, amount, reference } = payload as {
    accountId: string;
    amount: number;
    reference: string;
  };
  const res = await recordPayment(accountId, Number(amount), reference || `JIRA-${issueKey}`);
  if (res.ok && issueKey) {
    const updatedAcc = await getAccount(accountId);
    if (updatedAcc.ok && updatedAcc.data) {
      await syncJiraStatusLabel(issueKey, updatedAcc.data.state);
    }
    await postJiraAuditComment(issueKey, `Payment Recorded (${accountId})`, [
      `Account ID: ${accountId}`,
      `Amount: Rp ${Number(amount).toLocaleString('id-ID')}`,
      `Reference: ${reference || `JIRA-${issueKey}`}`,
      `Result: HTTP ${res.status} — Waterfall allocated & GL balanced.`,
    ]);
  }
  return res;
});

resolver.define('restructureAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, newTenorMonths, newAnnualRatePercent } = payload as {
    accountId: string;
    newTenorMonths: number;
    newAnnualRatePercent: number;
  };
  const res = await restructureAccount(
    accountId,
    Number(newTenorMonths),
    Number(newAnnualRatePercent)
  );
  if (res.ok && issueKey) {
    const [tr] = await Promise.all([
      transitionJiraIssue(issueKey, 'done'),
      syncJiraStatusLabel(issueKey, 'ACTIVE'),
    ]);
    const details = [
      `Account ID: ${accountId}`,
      `New Tenor: ${newTenorMonths} months`,
      `New Annual Rate: ${newAnnualRatePercent}% p.a.`,
      `Result: HTTP ${res.status} — Repayment schedule re-amortized.`,
      `JQL Label: crediq-active`,
    ];
    if (tr.transitioned && tr.toStatus) {
      details.push(`Jira Workflow: Auto-transitioned issue to "${tr.toStatus}".`);
    }
    await postJiraAuditComment(issueKey, `Loan Restructured (${accountId})`, details);
  }
  return res;
});

resolver.define('earlySettleAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, amount } = payload as { accountId: string; amount: number };
  const ref = `JIRA-SETTLE-${issueKey || Date.now()}`;
  const res = await earlySettleAccount(accountId, Number(amount), ref);
  if (res.ok && issueKey) {
    const [tr] = await Promise.all([
      transitionJiraIssue(issueKey, 'done'),
      syncJiraStatusLabel(issueKey, 'CLOSED'),
    ]);
    const details = [
      `Account ID: ${accountId}`,
      `Payoff Amount: Rp ${Number(amount).toLocaleString('id-ID')}`,
      `Reference: ${ref}`,
      `Result: HTTP ${res.status} — Loan settled early & CLOSED.`,
      `JQL Label: crediq-closed`,
    ];
    if (tr.transitioned && tr.toStatus) {
      details.push(`Jira Workflow: Auto-transitioned issue to "${tr.toStatus}".`);
    }
    await postJiraAuditComment(issueKey, `Early Settlement Completed (${accountId})`, details);
  }
  return res;
});

resolver.define('writeOffAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, amount } = payload as { accountId: string; amount: number };
  const res = await writeOffAccount(accountId, Number(amount));
  if (res.ok && issueKey) {
    const [tr] = await Promise.all([
      transitionJiraIssue(issueKey, 'done'),
      syncJiraStatusLabel(issueKey, 'WRITTEN_OFF'),
    ]);
    const details = [
      `Account ID: ${accountId}`,
      `Written Off Amount: Rp ${Number(amount).toLocaleString('id-ID')}`,
      `Result: HTTP ${res.status} — Balance-sheet receivables written off & GL posted.`,
      `JQL Label: crediq-written-off`,
    ];
    if (tr.transitioned && tr.toStatus) {
      details.push(`Jira Workflow: Auto-transitioned issue to "${tr.toStatus}".`);
    }
    await postJiraAuditComment(issueKey, `Loan Written Off (${accountId})`, details);
  }
  return res;
});

resolver.define('simulateTenors', async ({ payload }) => {
  const { principal, annualRatePercent, interestType } = payload as {
    principal: number;
    annualRatePercent: number;
    interestType?: string;
  };
  return compareTenors({
    principal: Number(principal),
    annualRatePercent: Number(annualRatePercent),
    interestType: interestType || 'DECLINING_BALANCE',
    tenors: [3, 6, 12, 24],
  });
});

resolver.define('getPortfolioSummary', async ({ context }) => {
  const projectKey =
    (context.extension as { project?: { key?: string } } | undefined)?.project?.key || '';
  const [accountsRes, recRes, fundRes, journalsRes, linkedTickets] = await Promise.all([
    listAccounts(),
    getReconciliation(),
    listFundingSources(),
    listJournalEntries(),
    getAccountTicketsMap(),
  ]);

  return {
    projectKey,
    accounts: accountsRes.ok && accountsRes.data ? accountsRes.data : [],
    reconciliation: recRes.ok ? recRes.data : null,
    fundingSources: fundRes.ok && fundRes.data ? fundRes.data : [],
    journals: journalsRes.ok && journalsRes.data ? journalsRes.data.slice(0, 25) : [],
    linkedTickets,
    error: !accountsRes.ok ? accountsRes.error : undefined,
  };
});

resolver.define('createEscalationTicket', async ({ payload, context }) => {
  const projectKey =
    (context.extension as { project?: { key?: string } } | undefined)?.project?.key || '';
  const { accountId, borrowerName, state, outstanding } = payload as {
    accountId: string;
    borrowerName: string;
    state: string;
    outstanding: number;
  };

  if (!projectKey) {
    return { ok: false, error: 'Project key not available in Jira context' };
  }

  const existingMap = await getAccountTicketsMap();
  if (existingMap[accountId]) {
    return { ok: true, issueKey: existingMap[accountId], alreadyExists: true };
  }

  const created = await createEscalationIssue({
    projectKey,
    summary: `[Crediq ${state}] Review account ${accountId.slice(0, 12)} — ${borrowerName}`,
    description: `Escalated from Crediq Portfolio & GL dashboard.\nAccount ID: ${accountId}\nBorrower: ${borrowerName}\nStatus: ${state}\nOutstanding Principal: Rp ${Number(
      outstanding || 0
    ).toLocaleString('id-ID')}`,
    labels: [stateToJiraLabel(state)],
  });

  if (created.ok && created.issueKey) {
    await storage.set(issueLinkKey(created.issueKey), accountId);
    await rememberAccountTicket(accountId, created.issueKey);
  }
  return created;
});

/**
 * Jira Issue Updated Trigger (avi:jira:updated:issue) — Bi-Directional Ledger Guardrail.
 */
export async function onIssueUpdated(event: {
  issue?: { key?: string };
  changelog?: {
    items?: Array<{ field?: string; fromString?: string; toString?: string }>;
  };
}) {
  const issueKey = event?.issue?.key || '';
  if (!issueKey) return;

  const statusChange = (event.changelog?.items || []).find((i) => i.field === 'status');
  if (!statusChange) return;

  const toStatus = (statusChange.toString || '').trim();
  if (!/done|closed|resolved|approved/i.test(toStatus)) return;

  const linkedAccountId = ((await storage.get(issueLinkKey(issueKey))) as string | undefined) || '';
  if (!linkedAccountId) return;

  const [accRes, recRes] = await Promise.all([getAccount(linkedAccountId), getReconciliation()]);
  if (!accRes.ok || !accRes.data) return;

  const acc = accRes.data;
  await syncJiraStatusLabel(issueKey, acc.state);
  const glLine =
    recRes.ok && recRes.data
      ? `Double-Entry GL: ${recRes.data.balanced ? 'BALANCED (0.0000 drift)' : `DRIFT ${recRes.data.drift}`}`
      : 'Double-Entry GL: unavailable';

  if (
    acc.state === 'PENDING' ||
    acc.state === 'FROZEN' ||
    acc.state === 'OVERDUE' ||
    acc.state === 'DEFAULT'
  ) {
    await postJiraAuditComment(issueKey, `Ledger Guardrail on "${toStatus}"`, [
      `Warning: Issue was moved to "${toStatus}", but linked Crediq account ${acc.id} is still ${acc.state} (DPD: ${acc.daysPastDue}).`,
      `Outstanding Principal: Rp ${Math.round(acc.eodBalancePrincipal).toLocaleString('id-ID')}`,
      glLine,
      'Action Required: Verify whether Disburse, Unfreeze, or Restructure should be executed in the Crediq Loan Context panel.',
    ]);
  } else {
    await postJiraAuditComment(issueKey, `Ledger Verified on "${toStatus}"`, [
      `Linked Crediq account ${acc.id} confirmed in ${acc.state} state (DPD: ${acc.daysPastDue}).`,
      `Outstanding Principal: Rp ${Math.round(acc.eodBalancePrincipal).toLocaleString('id-ID')}`,
      glLine,
    ]);
  }
}

/**
 * Hourly Scheduled Trigger (scheduledTrigger) — Autonomous GL Drift & Delinquency Watchdog.
 */
export async function onScheduledWatchdog() {
  return runWatchdogCheck();
}

export const handler = resolver.getDefinitions();

export {
  actionListAccounts,
  actionGetAccount,
  actionCheckGl,
  actionListJournals,
  actionOriginateAccount,
  actionSimulateTenors,
  actionToggleFreeze,
  actionRestructure,
};
