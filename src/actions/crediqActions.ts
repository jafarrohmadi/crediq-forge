import {
  compareTenors,
  getAccount,
  getReconciliation,
  getSchedule,
  listAccounts,
  listFundingSources,
  restructureAccount,
  toggleFreezeAccount,
} from '../services/crediqClient';

/**
 * Shared action handlers backing both the Rovo Risk & Ledger Analyst Agent (rovo:agent)
 * and the Atlassian MCP Server (rovo:mcp).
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
    return { error: 'accountId, newTenorMonths (>= 1), and newAnnualRatePercent (>= 0) are required' };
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
