import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@forge/api', () => ({
  storage: {
    get: vi.fn(),
    set: vi.fn(),
    getSecret: vi.fn(),
    setSecret: vi.fn(),
    deleteSecret: vi.fn(),
  },
}));

vi.mock('../src/services/crediqClient', () => ({
  getConfig: vi.fn(),
  listAccounts: vi.fn(),
  getAccount: vi.fn(),
  getSchedule: vi.fn(),
  getReconciliation: vi.fn(),
  listFundingSources: vi.fn(),
  listJournalEntries: vi.fn(),
  originateAccount: vi.fn(),
  compareTenors: vi.fn(),
  toggleFreezeAccount: vi.fn(),
  restructureAccount: vi.fn(),
}));

vi.mock('../src/services/jiraAudit', () => ({
  createEscalationIssue: vi.fn(),
  stateToJiraLabel: (s: string) => `crediq-${s.toLowerCase().replace(/_/g, '-')}`,
}));

import * as client from '../src/services/crediqClient';
import * as jiraAudit from '../src/services/jiraAudit';
import {
  actionCheckGl,
  actionGetAccount,
  actionListAccounts,
  actionListJournals,
  actionOriginateAccount,
  actionRestructure,
  actionSimulateTenors,
  actionToggleFreeze,
  runWatchdogCheck,
} from '../src/actions/crediqActions';

describe('crediqActions (Rovo MCP & Watchdog)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists and filters credit accounts by status', async () => {
    vi.mocked(client.listAccounts).mockResolvedValue({
      ok: true,
      status: 200,
      data: [
        {
          id: '01M93TEST1',
          userId: 'u1',
          borrowerName: 'Alice',
          productVersionId: 'p1',
          repaymentStructure: 'INSTALLMENT_BASED',
          interestType: 'DECLINING_BALANCE',
          interestRatePercent: 24,
          state: 'ACTIVE',
          principal: 1500000,
          creditLimit: 1500000,
          eodBalancePrincipal: 1000000,
          paidPrincipal: 500000,
          dueInterest: 0,
          paidInterest: 0,
          dueFee: 0,
          duePenalty: 0,
          daysPastDue: 0,
          ojkCapEnabled: true,
          createdAt: '2026-12-05',
        },
        {
          id: '01M93TEST2',
          userId: 'u2',
          borrowerName: 'Bob',
          productVersionId: 'p1',
          repaymentStructure: 'INSTALLMENT_BASED',
          interestType: 'DECLINING_BALANCE',
          interestRatePercent: 24,
          state: 'FROZEN',
          principal: 3000000,
          creditLimit: 3000000,
          eodBalancePrincipal: 3000000,
          paidPrincipal: 0,
          dueInterest: 0,
          paidInterest: 0,
          dueFee: 0,
          duePenalty: 0,
          daysPastDue: 12,
          ojkCapEnabled: true,
          createdAt: '2026-12-05',
        },
      ],
    });

    const res = await actionListAccounts({ statusFilter: 'FROZEN' });
    expect('accounts' in res && res.total).toBe(1);
    expect('accounts' in res && res.accounts?.[0]?.borrower).toBe('Bob');
  });

  it('validates accountId in actionGetAccount', async () => {
    const res = await actionGetAccount({});
    expect(res).toEqual({ error: 'accountId is required' });
  });

  it('returns GL reconciliation and funding facilities', async () => {
    vi.mocked(client.getReconciliation).mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        balanced: true,
        totalDebits: '91791566.0000',
        totalCredits: '91791566.0000',
        drift: '0.0000',
        entryCount: 74,
      },
    });
    vi.mocked(client.listFundingSources).mockResolvedValue({
      ok: true,
      status: 200,
      data: [
        {
          id: 'f1',
          name: 'Crediq Primary Liquidity Facility',
          type: 'INSTITUTIONAL',
          currencyCode: 'IDR',
          totalFacilityLimit: 10e9,
          utilizedFacility: 72400000,
        },
      ],
    });

    const res = await actionCheckGl();
    expect(res.reconciliation).toMatchObject({ balanced: true, drift: '0.0000' });
    expect(res.funding_facilities).toHaveLength(1);
  });

  it('lists double-entry journals and validates originateAccount', async () => {
    vi.mocked(client.listJournalEntries).mockResolvedValue({
      ok: true,
      status: 200,
      data: [
        {
          id: 'j1',
          accountId: '01M93TEST1',
          entryDate: '2026-12-05',
          description: 'DISBURSEMENT',
          lines: [
            { glAccountCode: '1201-LOAN-PORTFOLIO', entryType: 'DEBIT', amount: 1500000 },
            { glAccountCode: '1001-CASH', entryType: 'CREDIT', amount: 1500000 },
          ],
          totalDebit: 1500000,
          totalCredit: 1500000,
          balanced: true,
        },
      ],
    });

    const jRes = await actionListJournals({ limit: 5 });
    expect('journals' in jRes && jRes.total).toBe(1);

    expect(await actionOriginateAccount({ productId: '', borrowerName: '', principal: 0 })).toHaveProperty('error');
  });

  it('runs autonomous watchdog and creates alert ticket on GL drift', async () => {
    vi.mocked(client.getConfig).mockResolvedValue({
      baseUrl: 'https://crediq.id',
      companyId: '00000000-0000-0000-0000-000000000001',
      operatorEmail: 'ops',
      watchdogProjectKey: 'KAN',
      credentialsConfigured: true,
    });
    vi.mocked(client.getReconciliation).mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        balanced: false,
        totalDebits: '100.0000',
        totalCredits: '99.0000',
        drift: '1.0000',
        entryCount: 2,
      },
    });
    vi.mocked(client.listAccounts).mockResolvedValue({ ok: true, status: 200, data: [] });
    vi.mocked(jiraAudit.createEscalationIssue).mockResolvedValue({ ok: true, issueKey: 'KAN-99' });

    const summary = await runWatchdogCheck();
    expect(summary.glBalanced).toBe(false);
    expect(summary.ticketsCreated).toEqual(['KAN-99']);
  });

  it('validates inputs for simulate, toggleFreeze, and restructure', async () => {
    expect(await actionSimulateTenors({ principal: 0, annualRatePercent: 24 })).toHaveProperty('error');
    expect(await actionToggleFreeze({ accountId: 'acc1', action: 'invalid' })).toHaveProperty('error');
    expect(await actionRestructure({ accountId: 'acc1', newTenorMonths: 0, newAnnualRatePercent: 18 })).toHaveProperty('error');
  });
});
