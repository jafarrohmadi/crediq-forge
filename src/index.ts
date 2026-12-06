import Resolver from '@forge/resolver';
import { storage } from '@forge/api';
import {
  checkHealth,
  disburseAccount,
  getAccount,
  getConfig,
  getReconciliation,
  getSchedule,
  listAccounts,
  listFundingSources,
  recordPayment,
  restructureAccount,
  saveConfig,
  toggleFreezeAccount,
} from './services/crediqClient';
import { createEscalationIssue, postJiraAuditComment } from './services/jiraAudit';
import {
  actionCheckGl,
  actionGetAccount,
  actionListAccounts,
  actionRestructure,
  actionSimulateTenors,
  actionToggleFreeze,
} from './actions/crediqActions';

const resolver = new Resolver();

function issueLinkKey(issueKey: string): string {
  return `crediq:issue-link:${issueKey}`;
}

resolver.define('getConfig', async () => {
  return getConfig();
});

resolver.define('saveConfig', async ({ payload }) => {
  const data = payload as {
    baseUrl?: string;
    companyId?: string;
    operatorEmail?: string;
    operatorPasscode?: string;
  };
  return saveConfig({
    baseUrl: data.baseUrl || 'https://crediq.id',
    companyId: data.companyId || '00000000-0000-0000-0000-000000000001',
    operatorEmail: data.operatorEmail || '',
    operatorPassword: data.operatorPasscode,
  });
});

resolver.define('verifyConnection', async () => {
  const [health, rec, accounts] = await Promise.all([
    checkHealth(),
    getReconciliation(),
    listAccounts(),
  ]);
  return {
    healthOk: health.ok,
    healthStatus: health.status,
    authOk: rec.ok || accounts.ok,
    reconciliation: rec.ok ? rec.data : null,
    accountCount: accounts.ok && accounts.data ? accounts.data.length : 0,
    error: !health.ok
      ? health.error
      : !rec.ok && !accounts.ok
      ? rec.error || accounts.error
      : undefined,
  };
});

resolver.define('getIssueContext', async ({ context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const linkedAccountId = issueKey
    ? ((await storage.get(issueLinkKey(issueKey))) as string | undefined) || ''
    : '';

  const accountsRes = await listAccounts();
  if (!accountsRes.ok) {
    return {
      issueKey,
      linkedAccountId,
      account: null,
      schedules: [],
      availableAccounts: [],
      error: accountsRes.error,
    };
  }

  const availableAccounts = (accountsRes.data || []).slice(0, 30);
  let account = null;
  let schedules: unknown[] = [];
  if (linkedAccountId) {
    const [accRes, schRes] = await Promise.all([
      getAccount(linkedAccountId),
      getSchedule(linkedAccountId),
    ]);
    const listMatch = (accountsRes.data || []).find((a) => a.id === linkedAccountId);
    if (accRes.ok && accRes.data) {
      account = {
        ...accRes.data,
        repaymentStructure:
          listMatch?.repaymentStructure || accRes.data.repaymentStructure,
        interestType: listMatch?.interestType || accRes.data.interestType,
        interestRatePercent:
          accRes.data.interestRatePercent > 0
            ? accRes.data.interestRatePercent
            : listMatch?.interestRatePercent || 0,
        principal:
          accRes.data.principal > 0 ? accRes.data.principal : listMatch?.principal || 0,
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
  };
});

resolver.define('linkAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const accountId = String((payload as { accountId?: string }).accountId || '').trim();
  if (!issueKey || !accountId) {
    return { ok: false, error: 'Missing issueKey or accountId' };
  }
  await storage.set(issueLinkKey(issueKey), accountId);
  return { ok: true, accountId };
});

resolver.define('unlinkAccount', async ({ context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  if (issueKey) {
    await storage.delete(issueLinkKey(issueKey));
  }
  return { ok: true };
});

resolver.define('disburseAccount', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const accountId = String((payload as { accountId?: string }).accountId || '').trim();
  const res = await disburseAccount(accountId);
  if (res.ok && issueKey) {
    await postJiraAuditComment(issueKey, `Loan Disbursed (${accountId})`, [
      `Account ID: ${accountId}`,
      `Action: POST /api/v1/credit-accounts/${accountId}/disburse`,
      `Result: HTTP ${res.status} — Loan activated & double-entry GL posted.`,
    ]);
  }
  return res;
});

resolver.define('toggleFreeze', async ({ payload, context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key || '';
  const { accountId, action } = payload as { accountId: string; action: 'freeze' | 'unfreeze' };
  const res = await toggleFreezeAccount(accountId, action);
  if (res.ok && issueKey) {
    await postJiraAuditComment(
      issueKey,
      `Account ${action === 'freeze' ? 'Frozen' : 'Unfrozen'} (${accountId})`,
      [
        `Account ID: ${accountId}`,
        `Action: PATCH /api/v1/credit-accounts/${accountId}/${action}`,
        `Result: HTTP ${res.status} — ${
          action === 'freeze' ? 'EOD accruals halted.' : 'Account restored to active servicing.'
        }`,
      ]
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
    await postJiraAuditComment(issueKey, `Loan Restructured (${accountId})`, [
      `Account ID: ${accountId}`,
      `New Tenor: ${newTenorMonths} months`,
      `New Annual Rate: ${newAnnualRatePercent}% p.a.`,
      `Result: HTTP ${res.status} — Repayment schedule re-amortized.`,
    ]);
  }
  return res;
});

resolver.define('getPortfolioSummary', async ({ context }) => {
  const projectKey =
    (context.extension as { project?: { key?: string } } | undefined)?.project?.key || '';
  const [accountsRes, recRes, fundRes] = await Promise.all([
    listAccounts(),
    getReconciliation(),
    listFundingSources(),
  ]);

  return {
    projectKey,
    accounts: accountsRes.ok && accountsRes.data ? accountsRes.data : [],
    reconciliation: recRes.ok ? recRes.data : null,
    fundingSources: fundRes.ok && fundRes.data ? fundRes.data : [],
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

  const created = await createEscalationIssue({
    projectKey,
    summary: `[Crediq ${state}] Review account ${accountId.slice(0, 12)} — ${borrowerName}`,
    description: `Escalated from Crediq Portfolio & GL dashboard.\nAccount ID: ${accountId}\nBorrower: ${borrowerName}\nStatus: ${state}\nOutstanding Principal: Rp ${Number(
      outstanding || 0
    ).toLocaleString('id-ID')}`,
  });

  if (created.ok && created.issueKey) {
    await storage.set(issueLinkKey(created.issueKey), accountId);
  }
  return created;
});

export const handler = resolver.getDefinitions();

export {
  actionListAccounts,
  actionGetAccount,
  actionCheckGl,
  actionSimulateTenors,
  actionToggleFreeze,
  actionRestructure,
};
