import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  BarChart,
  Box,
  Button,
  ButtonGroup,
  Code,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  Textfield,
  xcss,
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
  linkedTickets?: Record<string, string>;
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

const pageWrapStyle = xcss({
  padding: 'space.300',
  width: '100%',
});

const headerCardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.300',
  width: '100%',
});

const sectionCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.300',
  width: '100%',
});

const kpiCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.250',
  width: '100%',
});

const tabBodyStyle = xcss({
  paddingBlockStart: 'space.250',
  width: '100%',
});

const ProjectPage = () => {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState<{
    type: 'success' | 'error';
    text: string;
    issueKey?: string;
  } | null>(null);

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
      })) as { ok?: boolean; issueKey?: string; alreadyExists?: boolean; error?: string };

      if (res.ok && res.issueKey) {
        const key = res.issueKey;
        setData((prev) =>
          prev
            ? {
                ...prev,
                linkedTickets: { ...(prev.linkedTickets || {}), [acc.id]: key },
              }
            : prev
        );
        setNotice({
          type: 'success',
          text: res.alreadyExists
            ? `An active Jira ticket (${key}) already exists for ${acc.borrowerName}.`
            : `Created & linked Jira ticket ${key} for ${acc.borrowerName} (${acc.id.slice(0, 12)}).`,
          issueKey: key,
        });
      } else {
        setNotice({
          type: 'error',
          text: `Escalation failed: ${res.error || 'Unknown error'}`,
        });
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
      <Box xcss={sectionCardStyle}>
        <Inline space="space.150" alignBlock="center">
          <Spinner size="medium" />
          <Stack space="space.050">
            <Heading as="h4">Connecting to Crediq Core</Heading>
            <Text color="color.text.subtle">
              Syncing live credit accounts, double-entry General Ledger, and liquidity facilities...
            </Text>
          </Stack>
        </Inline>
      </Box>
    );
  }

  if (data?.error) {
    return (
      <EmptyState
        header="Crediq Core Connection Required"
        description={data.error}
        primaryAction={
          <Button appearance="primary" onClick={() => void load()}>
            Retry Connection
          </Button>
        }
      />
    );
  }

  const accounts = data?.accounts || [];
  const matchesStatus = (a: PortfolioData['accounts'][number], st: (typeof STATUS_FILTERS)[number]) =>
    st === 'ALL'
      ? true
      : st === 'OVERDUE'
      ? a.state === 'OVERDUE' || a.state === 'DEFAULT' || a.daysPastDue > 0
      : a.state === st;

  const statusCounts: Record<(typeof STATUS_FILTERS)[number], number> = {
    ALL: accounts.length,
    ACTIVE: accounts.filter((a) => matchesStatus(a, 'ACTIVE')).length,
    PENDING: accounts.filter((a) => matchesStatus(a, 'PENDING')).length,
    FROZEN: accounts.filter((a) => matchesStatus(a, 'FROZEN')).length,
    OVERDUE: accounts.filter((a) => matchesStatus(a, 'OVERDUE')).length,
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredAccounts = accounts.filter((a) => {
    if (!matchesStatus(a, statusFilter)) return false;
    if (!normalizedQuery) return true;
    return (
      a.borrowerName.toLowerCase().includes(normalizedQuery) ||
      a.id.toLowerCase().includes(normalizedQuery) ||
      a.repaymentStructure.toLowerCase().includes(normalizedQuery)
    );
  });

  const totalOutstanding = accounts.reduce((s, a) => s + (a.eodBalancePrincipal || 0), 0);
  const activeCount = accounts.filter((a) => a.state === 'ACTIVE').length;
  const pendingCount = statusCounts.PENDING;
  const frozenCount = statusCounts.FROZEN;
  const delinquentCount = statusCounts.OVERDUE;
  const rec = data?.reconciliation;
  const hasGlDrift = Boolean(rec && !rec.balanced);
  const hasAttentionItems = hasGlDrift || delinquentCount > 0 || pendingCount > 0 || frozenCount > 0;

  const attentionParts: string[] = [];
  if (hasGlDrift) attentionParts.push(`GL drift detected (${rec?.drift})`);
  if (delinquentCount > 0)
    attentionParts.push(`${delinquentCount} overdue account${delinquentCount > 1 ? 's' : ''} past due`);
  if (pendingCount > 0)
    attentionParts.push(`${pendingCount} pending loan${pendingCount > 1 ? 's' : ''} awaiting disbursement`);
  if (frozenCount > 0)
    attentionParts.push(`${frozenCount} frozen account${frozenCount > 1 ? 's' : ''} awaiting review`);

  const getRowAction = (state: string) => {
    switch (state) {
      case 'PENDING':
        return { label: 'Review & Disburse', appearance: 'primary' as const };
      case 'OVERDUE':
      case 'DEFAULT':
        return { label: 'Escalate Collection', appearance: 'warning' as const };
      case 'FROZEN':
        return { label: 'Review Freeze', appearance: 'default' as const };
      case 'CLOSED':
      case 'WRITTEN_OFF':
        return { label: 'Audit Ticket', appearance: 'subtle' as const };
      default:
        return { label: 'Open Servicing Ticket', appearance: 'default' as const };
    }
  };

  const head = {
    cells: [
      { key: 'id', content: 'Account ID' },
      { key: 'borrower', content: 'Borrower' },
      { key: 'structure', content: 'Product Type' },
      { key: 'state', content: 'Status' },
      { key: 'outstanding', content: 'Outstanding' },
      { key: 'dpd', content: 'DPD' },
      { key: 'action', content: 'Recommended Action' },
    ],
  };

  const linkedTickets = data?.linkedTickets || {};

  const rows = filteredAccounts.map((a) => {
    const rowAction = getRowAction(a.state);
    const existingTicketKey = linkedTickets[a.id];
    return {
      key: a.id,
      cells: [
        { key: 'id', content: <Code>{a.id.slice(0, 14)}</Code> },
        { key: 'borrower', content: <Strong>{a.borrowerName}</Strong> },
        { key: 'structure', content: <Tag text={a.repaymentStructure.replace(/_/g, ' ')} /> },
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
        { key: 'dpd', content: `${a.daysPastDue}d` },
        {
          key: 'action',
          content: existingTicketKey ? (
            <Link href={`/browse/${existingTicketKey}`}>Open {existingTicketKey}</Link>
          ) : (
            <Button
              appearance={rowAction.appearance}
              isDisabled={busyId === a.id}
              onClick={() => void handleEscalate(a)}
            >
              {busyId === a.id ? 'Creating...' : rowAction.label}
            </Button>
          ),
        },
      ],
    };
  });

  const journalHead = {
    cells: [
      { key: 'date', content: 'Date' },
      { key: 'acc', content: 'Account' },
      { key: 'desc', content: 'Event / Description' },
      { key: 'dr', content: 'Debit Lines' },
      { key: 'cr', content: 'Credit Lines' },
      { key: 'bal', content: 'Integrity' },
    ],
  };

  const journalRows = (data?.journals || []).map((j) => ({
    key: j.id,
    cells: [
      { key: 'date', content: j.entryDate },
      { key: 'acc', content: j.accountId ? <Code>{j.accountId.slice(0, 12)}</Code> : '—' },
      { key: 'desc', content: j.description.slice(0, 44) },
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
            {j.balanced ? 'BALANCED' : 'DRIFT'}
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
        { key: 'tenor', content: <Strong>{`${months} months`}</Strong> },
        { key: 'monthly', content: formatIDR(monthly) },
        { key: 'interest', content: formatIDR(r.total_interest) },
        { key: 'total', content: <Strong>{formatIDR(r.total_payment)}</Strong> },
      ],
    };
  });

  const simChartData = simRows.map((r, idx) => {
    const months = r.tenor_months ?? r.tenor ?? idx + 1;
    return [
      `${months}m`,
      Math.round(Number(r.total_payment || 0) / 1_000_000 * 100) / 100,
    ];
  });

  return (
    <Box xcss={pageWrapStyle}>
      <Stack space="space.300">
        {/* Header Banner Card */}
        <Box xcss={headerCardStyle}>
          <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
            <Stack space="space.100">
              <Inline space="space.150" alignBlock="center" shouldWrap>
                <Heading as="h2">Crediq Portfolio & Double-Entry GL</Heading>
                {rec && (
                  <Lozenge appearance={rec.balanced ? 'success' : 'removed'} isBold>
                    {rec.balanced ? 'GL BALANCED · 0.0000 DRIFT' : `GL DRIFT ${rec.drift}`}
                  </Lozenge>
                )}
              </Inline>
              <Text color="color.text.subtle">
                Monitor live credit accounts, liquidity utilization, General Ledger integrity, and
                loan tenor simulations in real time.
              </Text>
            </Stack>
            <Button appearance="primary" isDisabled={loading} onClick={() => void load()}>
              {loading ? 'Syncing...' : 'Refresh Live Data'}
            </Button>
          </Inline>
        </Box>

        <Tabs id="crediq-project-tabs">
          <TabList>
            <Tab>Portfolio & GL ({accounts.length})</Tab>
            <Tab>General Ledger Journals ({(data?.journals || []).length})</Tab>
            <Tab>Loan Tenor Simulator</Tab>
          </TabList>

          <TabPanel>
            <Box xcss={tabBodyStyle}>
              <Stack space="space.300">
                {notice && (
                  <SectionMessage
                    appearance={notice.type}
                    title={notice.type === 'success' ? 'Jira Ticket Created' : 'Escalation Failed'}
                  >
                    <Inline space="space.150" alignBlock="center" shouldWrap>
                      <Text>{notice.text}</Text>
                      {notice.issueKey && (
                        <Link href={`/browse/${notice.issueKey}`}>Open {notice.issueKey}</Link>
                      )}
                    </Inline>
                  </SectionMessage>
                )}

                {/* 4-Card Equal-Width & Equal-Height KPI Strip */}
                <Inline grow="fill" alignBlock="stretch" space="space.250">
                  <Box xcss={kpiCardStyle}>
                    <Stack space="space.100">
                      <Text color="color.text.subtlest">CREDIT ACCOUNTS</Text>
                      <Heading as="h2">{accounts.length}</Heading>
                      <Text color="color.text.subtle">{activeCount} active servicing</Text>
                    </Stack>
                  </Box>

                  <Box xcss={kpiCardStyle}>
                    <Stack space="space.100">
                      <Text color="color.text.subtlest">NET OUTSTANDING</Text>
                      <Heading as="h2">{formatIDR(totalOutstanding)}</Heading>
                      <Text color="color.text.subtle">Remaining unpaid principal</Text>
                    </Stack>
                  </Box>

                  <Box xcss={kpiCardStyle}>
                    <Stack space="space.100">
                      <Text color="color.text.subtlest">DELINQUENCY (DPD &gt; 0)</Text>
                      <Heading as="h2">{delinquentCount}</Heading>
                      <Text color="color.text.subtle">
                        {delinquentCount === 0 ? 'Portfolio 100% current' : 'Requires risk review'}
                      </Text>
                    </Stack>
                  </Box>

                  <Box xcss={kpiCardStyle}>
                    <Stack space="space.100">
                      <Text color="color.text.subtlest">DOUBLE-ENTRY GL</Text>
                      <Heading as="h2">{rec ? `${rec.entryCount} entries` : '—'}</Heading>
                      <Inline space="space.100" alignBlock="center">
                        <Lozenge appearance={rec?.balanced ? 'success' : 'removed'} isBold>
                          {rec?.balanced ? 'BALANCED' : 'CHECK GL'}
                        </Lozenge>
                        <Text color="color.text.subtle">
                          {rec ? `Total Debits ${formatIDR(rec.totalDebits)}` : '—'}
                        </Text>
                      </Inline>
                    </Stack>
                  </Box>
                </Inline>

                {/* Action Queue — What Needs Ops Attention Now */}
                {hasAttentionItems ? (
                  <SectionMessage
                    appearance={hasGlDrift || delinquentCount > 0 ? 'warning' : 'information'}
                    title="Action Queue — Items Needing Review"
                  >
                    <Stack space="space.150">
                      <Text>{attentionParts.join(' · ')}.</Text>
                      <ButtonGroup>
                        {pendingCount > 0 && (
                          <Button
                            appearance="primary"
                            onClick={() => setStatusFilter('PENDING')}
                          >
                            {`Review Pending (${pendingCount})`}
                          </Button>
                        )}
                        {frozenCount > 0 && (
                          <Button
                            appearance="default"
                            onClick={() => setStatusFilter('FROZEN')}
                          >
                            {`Review Frozen (${frozenCount})`}
                          </Button>
                        )}
                        {delinquentCount > 0 && (
                          <Button
                            appearance="warning"
                            onClick={() => setStatusFilter('OVERDUE')}
                          >
                            {`Review Overdue (${delinquentCount})`}
                          </Button>
                        )}
                        {statusFilter !== 'ALL' && (
                          <Button appearance="subtle" onClick={() => setStatusFilter('ALL')}>
                            Show All Accounts
                          </Button>
                        )}
                      </ButtonGroup>
                    </Stack>
                  </SectionMessage>
                ) : (
                  <SectionMessage appearance="success" title="All Accounts Current">
                    <Text>
                      No pending disbursements, frozen accounts, overdue balances, or GL drift
                      require urgent action right now.
                    </Text>
                  </SectionMessage>
                )}

                {/* Liquidity Facilities Card with ProgressBar */}
                {(data?.fundingSources || []).length > 0 && (
                  <Box xcss={sectionCardStyle}>
                    <Stack space="space.200">
                      <Heading as="h4">Liquidity Facilities & Utilization</Heading>
                      {(data?.fundingSources || []).map((f) => {
                        const ratio =
                          f.totalFacilityLimit > 0
                            ? Math.min(1, Math.max(0, f.utilizedFacility / f.totalFacilityLimit))
                            : 0;
                        const pct = (ratio * 100).toFixed(2);
                        return (
                          <Stack key={f.id} space="space.100">
                            <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
                              <Inline space="space.150" alignBlock="center">
                                <Strong>{f.name}</Strong>
                                <Tag text={f.type} />
                              </Inline>
                              <Text color="color.text.subtle">
                                Utilized <Strong>{formatIDR(f.utilizedFacility)}</Strong> of{' '}
                                {formatIDR(f.totalFacilityLimit)} ({pct}%)
                              </Text>
                            </Inline>
                            <ProgressBar value={ratio} appearance="success" />
                          </Stack>
                        );
                      })}
                    </Stack>
                  </Box>
                )}

                {/* Live Credit Accounts Card */}
                <Box xcss={sectionCardStyle}>
                  <Stack space="space.250">
                    <Stack space="space.075">
                      <Heading as="h4">Live Credit Accounts ({filteredAccounts.length})</Heading>
                      <Text color="color.text.subtle">
                        Filter by status or search a borrower to escalate any account into a linked
                        Jira ticket.
                      </Text>
                    </Stack>

                    <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
                      <Box>
                        <ButtonGroup>
                          {STATUS_FILTERS.map((st) => (
                            <Button
                              key={st}
                              appearance={statusFilter === st ? 'primary' : 'subtle'}
                              onClick={() => setStatusFilter(st)}
                            >
                              {`${st} (${statusCounts[st]})`}
                            </Button>
                          ))}
                        </ButtonGroup>
                      </Box>
                      <Box>
                        <Textfield
                          id="account-search"
                          width="medium"
                          placeholder="Search borrower or ID"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                        />
                      </Box>
                    </Inline>

                    <DynamicTable
                      head={head}
                      rows={rows}
                      rowsPerPage={10}
                      emptyView={<Text>No credit accounts match the current filter or search.</Text>}
                    />
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box xcss={tabBodyStyle}>
              <Stack space="space.300">
                {rec && (
                  <SectionMessage
                    appearance={rec.balanced ? 'success' : 'error'}
                    title="Trial Balance Verification"
                  >
                    <Text>
                      <Strong>{rec.balanced ? 'BALANCED' : 'DRIFT DETECTED'}</Strong> · Total Debits{' '}
                      {formatIDR(rec.totalDebits)} = Total Credits {formatIDR(rec.totalCredits)} ·
                      Drift: <Code>{rec.drift}</Code> across {rec.entryCount} entries
                    </Text>
                  </SectionMessage>
                )}
                <Box xcss={sectionCardStyle}>
                  <Stack space="space.200">
                    <Heading as="h4">Recent Double-Entry Journal Entries</Heading>
                    <DynamicTable
                      head={journalHead}
                      rows={journalRows}
                      rowsPerPage={10}
                      emptyView={<Text>No journal entries found.</Text>}
                    />
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box xcss={tabBodyStyle}>
              <Stack space="space.300">
                <Box xcss={sectionCardStyle}>
                  <Stack space="space.250">
                    <Stack space="space.075">
                      <Heading as="h4">Loan Tenor Simulator</Heading>
                      <Text color="color.text.subtle">
                        Compare monthly installments and total interest across 3, 6, 12, and
                        24-month tenors before quoting a borrower.
                      </Text>
                    </Stack>

                    <Inline space="space.250" alignBlock="end" shouldWrap>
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
                          value={
                            INTEREST_OPTIONS.find((o) => o.value === simType) || INTEREST_OPTIONS[0]
                          }
                          onChange={(opt) =>
                            setSimType(opt ? String(opt.value) : 'DECLINING_BALANCE')
                          }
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
                  </Stack>
                </Box>

                {simTableRows.length > 0 ? (
                  <Box xcss={sectionCardStyle}>
                    <Stack space="space.250">
                      <Heading as="h4">Comparison Results (3 / 6 / 12 / 24 Months)</Heading>
                      <BarChart
                        data={simChartData}
                        xAccessor={0}
                        yAccessor={1}
                        title="Total Repayable by Tenor (IDR Millions)"
                      />
                      <DynamicTable head={simHead} rows={simTableRows} />
                    </Stack>
                  </Box>
                ) : (
                  !simLoading &&
                  !simError && (
                    <SectionMessage appearance="information" title="Ready to Simulate">
                      <Text>
                        Enter the loan principal, annual rate, and interest method above, then click{' '}
                        <Strong>Run Live Comparison</Strong> to preview monthly installments across
                        3, 6, 12, and 24-month tenors.
                      </Text>
                    </SectionMessage>
                  )
                )}
              </Stack>
            </Box>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPage />
  </React.StrictMode>
);
