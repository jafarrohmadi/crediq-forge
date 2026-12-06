import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

interface PortfolioData {
  projectKey: string;
  accounts: Array<{
    id: string;
    borrowerName: string;
    repaymentStructure: string;
    state: string;
    principal: number;
    eodBalancePrincipal: number;
    daysPastDue: number;
  }>;
  reconciliation: {
    balanced: boolean;
    totalDebits: string;
    totalCredits: string;
    drift: string;
    entryCount: number;
  } | null;
  fundingSources: Array<{
    id: string;
    name: string;
    type: string;
    totalFacilityLimit: number;
    utilizedFacility: number;
  }>;
  journals: Array<{
    id: string;
    accountId: string;
    entryDate: string;
    description: string;
    lines: Array<{ glAccountCode: string; entryType: string; amount: number }>;
    totalDebit: number;
    totalCredit: number;
    balanced: boolean;
  }>;
  error?: string;
}

interface TenorComparisonRow {
  tenor_months?: number;
  tenor?: number;
  pmt?: number | string;
  monthly_payment?: number | string;
  total_interest: number | string;
  total_payment: number | string;
}

const formatIDR = (n: number | string) =>
  `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

const STATUS_FILTERS = ['ALL', 'ACTIVE', 'PENDING', 'FROZEN', 'OVERDUE'] as const;

const INTEREST_OPTIONS = [
  { label: 'Declining Balance (Annuity)', value: 'DECLINING_BALANCE' },
  { label: 'Flat Rate', value: 'FLAT' },
];

const ProjectPage = () => {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('ALL');
  const [notice, setNotice] = useState<string | null>(null);

  // Loan Simulator State
  const [simPrincipal, setSimPrincipal] = useState('15000000');
  const [simRate, setSimRate] = useState('24');
  const [simType, setSimType] = useState('DECLINING_BALANCE');
  const [simLoading, setSimLoading] = useState(false);
  const [simRows, setSimRows] = useState<TenorComparisonRow[]>([]);
  const [simError, setSimError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getPortfolioSummary')) as PortfolioData;
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleEscalate = async (acc: PortfolioData['accounts'][number]) => {
    setBusyId(acc.id);
    setNotice(null);
    try {
      const res = (await invoke('createEscalationTicket', {
        accountId: acc.id,
        borrowerName: acc.borrowerName,
        state: acc.state,
        outstanding: acc.eodBalancePrincipal,
      })) as { ok?: boolean; issueKey?: string; error?: string };

      if (res.ok && res.issueKey) {
        setNotice(`Created & linked Jira ticket ${res.issueKey} for account ${acc.id.slice(0, 12)}.`);
      } else {
        setNotice(`Escalation failed: ${res.error || 'Unknown error'}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRunSimulation = async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const res = (await invoke('simulateTenors', {
        principal: Number(simPrincipal),
        annualRatePercent: Number(simRate),
        interestType: simType,
      })) as { ok?: boolean; data?: { comparisons?: TenorComparisonRow[] }; error?: string };

      if (!res.ok) {
        setSimError(res.error || 'Simulation request failed');
        setSimRows([]);
      } else {
        setSimRows(res.data?.comparisons || []);
      }
    } catch (err) {
      setSimError(String(err));
    } finally {
      setSimLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner />
        <Text>Syncing live portfolio & General Ledger from Crediq Core...</Text>
      </Inline>
    );
  }

  if (data?.error) {
    return (
      <SectionMessage appearance="warning" title="Crediq Core Connection Required">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  const accounts = data?.accounts || [];
  const filteredAccounts =
    statusFilter === 'ALL'
      ? accounts
      : accounts.filter((a) =>
          statusFilter === 'OVERDUE'
            ? a.state === 'OVERDUE' || a.state === 'DEFAULT' || a.daysPastDue > 0
            : a.state === statusFilter
        );

  const totalOutstanding = accounts.reduce((s, a) => s + (a.eodBalancePrincipal || 0), 0);
  const delinquentCount = accounts.filter(
    (a) => a.daysPastDue > 0 || a.state === 'OVERDUE' || a.state === 'DEFAULT'
  ).length;
  const rec = data?.reconciliation;

  const head = {
    cells: [
      { key: 'id', content: 'Account ID' },
      { key: 'borrower', content: 'Borrower' },
      { key: 'structure', content: 'Structure' },
      { key: 'state', content: 'Status' },
      { key: 'outstanding', content: 'Outstanding' },
      { key: 'dpd', content: 'DPD' },
      { key: 'action', content: 'Jira Ops' },
    ],
  };

  const rows = filteredAccounts.slice(0, 20).map((a) => ({
    key: a.id,
    cells: [
      { key: 'id', content: a.id.slice(0, 14) },
      { key: 'borrower', content: a.borrowerName },
      { key: 'structure', content: a.repaymentStructure },
      {
        key: 'state',
        content: (
          <Lozenge
            appearance={
              a.state === 'ACTIVE'
                ? 'success'
                : a.state === 'FROZEN'
                ? 'moved'
                : a.state === 'OVERDUE' || a.state === 'DEFAULT'
                ? 'removed'
                : 'default'
            }
          >
            {a.state}
          </Lozenge>
        ),
      },
      { key: 'outstanding', content: formatIDR(a.eodBalancePrincipal) },
      { key: 'dpd', content: String(a.daysPastDue) },
      {
        key: 'action',
        content: (
          <Button
            appearance="subtle"
            isDisabled={busyId === a.id}
            onClick={() => void handleEscalate(a)}
          >
            Create Jira Ticket
          </Button>
        ),
      },
    ],
  }));

  const journalHead = {
    cells: [
      { key: 'date', content: 'Date' },
      { key: 'acc', content: 'Account' },
      { key: 'desc', content: 'Event / Description' },
      { key: 'dr', content: 'Debits' },
      { key: 'cr', content: 'Credits' },
      { key: 'bal', content: 'Check' },
    ],
  };

  const journalRows = (data?.journals || []).map((j) => ({
    key: j.id,
    cells: [
      { key: 'date', content: j.entryDate },
      { key: 'acc', content: j.accountId ? j.accountId.slice(0, 12) : '—' },
      { key: 'desc', content: j.description.slice(0, 48) },
      {
        key: 'dr',
        content: j.lines
          .filter((l) => l.entryType === 'DEBIT')
          .map((l) => `${l.glAccountCode}: ${formatIDR(l.amount)}`)
          .join(' | '),
      },
      {
        key: 'cr',
        content: j.lines
          .filter((l) => l.entryType === 'CREDIT')
          .map((l) => `${l.glAccountCode}: ${formatIDR(l.amount)}`)
          .join(' | '),
      },
      {
        key: 'bal',
        content: (
          <Lozenge appearance={j.balanced ? 'success' : 'removed'}>
            {j.balanced ? 'BALANCED' : 'UNBALANCED'}
          </Lozenge>
        ),
      },
    ],
  }));

  const simHead = {
    cells: [
      { key: 'tenor', content: 'Tenor' },
      { key: 'monthly', content: 'Monthly Installment' },
      { key: 'interest', content: 'Total Interest' },
      { key: 'total', content: 'Total Repayable' },
    ],
  };

  const simTableRows = simRows.map((r, idx) => {
    const months = r.tenor_months ?? r.tenor ?? idx + 1;
    const monthly = r.pmt ?? r.monthly_payment ?? 0;
    return {
      key: `tenor-${months}`,
      cells: [
        { key: 'tenor', content: `${months} months` },
        { key: 'monthly', content: formatIDR(monthly) },
        { key: 'interest', content: formatIDR(r.total_interest) },
        { key: 'total', content: formatIDR(r.total_payment) },
      ],
    };
  });

  return (
    <Stack space="space.250">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h2">Crediq Portfolio & Double-Entry GL</Heading>
          <Text>
            Live credit accounts, liquidity headroom, real-time trial balance, and deterministic
            tenor simulation from Crediq Core.
          </Text>
        </Stack>
        <Button appearance="primary" onClick={() => void load()}>
          Sync Live Core
        </Button>
      </Inline>

      <Tabs id="crediq-project-tabs">
        <TabList>
          <Tab>Portfolio & GL ({accounts.length})</Tab>
          <Tab>General Ledger Journals ({(data?.journals || []).length})</Tab>
          <Tab>Loan Tenor Simulator</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.200">
            {notice && (
              <SectionMessage appearance="information">
                <Text>{notice}</Text>
              </SectionMessage>
            )}

            <Inline space="space.300" shouldWrap>
              <Box>
                <Text>Credit Accounts</Text>
                <Heading as="h3">{accounts.length}</Heading>
              </Box>
              <Box>
                <Text>Total Outstanding</Text>
                <Heading as="h3">{formatIDR(totalOutstanding)}</Heading>
              </Box>
              <Box>
                <Text>Delinquent (DPD &gt; 0)</Text>
                <Heading as="h3">{delinquentCount}</Heading>
              </Box>
              <Box>
                <Text>General Ledger</Text>
                {rec ? (
                  <Stack space="space.050">
                    <Box>
                      <Lozenge appearance={rec.balanced ? 'success' : 'removed'}>
                        {rec.balanced ? 'BALANCED' : 'DRIFT DETECTED'}
                      </Lozenge>
                    </Box>
                    <Text>
                      Σ DR {formatIDR(rec.totalDebits)} ({rec.entryCount} entries)
                    </Text>
                  </Stack>
                ) : (
                  <Text>—</Text>
                )}
              </Box>
            </Inline>

            {(data?.fundingSources || []).length > 0 && (
              <Stack space="space.100">
                <Heading as="h4">Liquidity Facilities</Heading>
                {(data?.fundingSources || []).map((f) => (
                  <Text key={f.id}>
                    <Strong>{f.name}</Strong> ({f.type}) — Limit: {formatIDR(f.totalFacilityLimit)} ·
                    Utilized: {formatIDR(f.utilizedFacility)}
                  </Text>
                ))}
              </Stack>
            )}

            <Stack space="space.100">
              <Inline spread="space-between" alignBlock="center">
                <Heading as="h4">Live Credit Accounts ({filteredAccounts.length})</Heading>
                <ButtonGroup>
                  {STATUS_FILTERS.map((st) => (
                    <Button
                      key={st}
                      appearance={statusFilter === st ? 'primary' : 'subtle'}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st}
                    </Button>
                  ))}
                </ButtonGroup>
              </Inline>
              <DynamicTable
                head={head}
                rows={rows}
                emptyView={<Text>No credit accounts match the selected filter.</Text>}
              />
            </Stack>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.200">
            {rec && (
              <SectionMessage appearance={rec.balanced ? 'success' : 'error'}>
                <Text>
                  Double-Entry Trial Balance: <Strong>{rec.balanced ? 'BALANCED' : 'DRIFT DETECTED'}</Strong>{' '}
                  · Σ Debits {formatIDR(rec.totalDebits)} === Σ Credits {formatIDR(rec.totalCredits)}{' '}
                  (Drift: {rec.drift} across {rec.entryCount} entries)
                </Text>
              </SectionMessage>
            )}
            <DynamicTable
              head={journalHead}
              rows={journalRows}
              emptyView={<Text>No journal entries found.</Text>}
            />
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.200">
            <Text>
              Run a live deterministic amortization comparison against{' '}
              <Strong>POST /public/v1/compare-tenors</Strong> on Crediq Core.
            </Text>

            <Inline space="space.150" alignBlock="end" shouldWrap>
              <Box>
                <Label labelFor="sim-principal">Principal (IDR)</Label>
                <Textfield
                  id="sim-principal"
                  value={simPrincipal}
                  onChange={(e) => setSimPrincipal(e.target.value)}
                />
              </Box>
              <Box>
                <Label labelFor="sim-rate">Annual Interest Rate (%)</Label>
                <Textfield
                  id="sim-rate"
                  value={simRate}
                  onChange={(e) => setSimRate(e.target.value)}
                />
              </Box>
              <Box>
                <Label labelFor="sim-type">Interest Method</Label>
                <Select
                  inputId="sim-type"
                  options={INTEREST_OPTIONS}
                  value={INTEREST_OPTIONS.find((o) => o.value === simType) || INTEREST_OPTIONS[0]}
                  onChange={(opt) => setSimType(opt ? String(opt.value) : 'DECLINING_BALANCE')}
                />
              </Box>
              <Button
                appearance="primary"
                isDisabled={simLoading}
                onClick={() => void handleRunSimulation()}
              >
                {simLoading ? 'Simulating...' : 'Run Live Comparison'}
              </Button>
            </Inline>

            {simError && (
              <SectionMessage appearance="error">
                <Text>{simError}</Text>
              </SectionMessage>
            )}

            {simTableRows.length > 0 && <DynamicTable head={simHead} rows={simTableRows} />}
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPage />
  </React.StrictMode>
);
