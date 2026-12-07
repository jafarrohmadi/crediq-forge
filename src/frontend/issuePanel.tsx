import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Label,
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

interface AccountSummary {
  id: string;
  borrowerName: string;
  repaymentStructure: string;
  interestRatePercent: number;
  state: string;
  principal: number;
  eodBalancePrincipal: number;
  paidPrincipal: number;
  daysPastDue: number;
  ojkCapEnabled: boolean;
}

interface ProductSummary {
  id: string;
  name: string;
  repaymentStructure: string;
  interestRatePercent: number;
  defaultTenorMonths: number;
}

interface ScheduleRow {
  installmentNumber: number;
  dueDate: string;
  expectedPrincipal: number;
  expectedInterest: number;
  paidPrincipal: number;
  state: string;
}

interface IssueContextData {
  issueKey: string;
  linkedAccountId: string;
  account: AccountSummary | null;
  schedules: ScheduleRow[];
  availableAccounts: AccountSummary[];
  products: ProductSummary[];
  error?: string;
}

const formatIDR = (n: number) => `Rp ${Math.round(n || 0).toLocaleString('id-ID')}`;

const stateAppearance = (state: string) => {
  switch (state) {
    case 'ACTIVE':
      return 'success' as const;
    case 'PENDING':
      return 'inprogress' as const;
    case 'FROZEN':
      return 'moved' as const;
    case 'OVERDUE':
    case 'DEFAULT':
    case 'WRITTEN_OFF':
      return 'removed' as const;
    default:
      return 'default' as const;
  }
};

const panelWrapStyle = xcss({
  paddingBlock: 'space.150',
  paddingInline: 'space.100',
});

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.250',
});

const headerStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.250',
});

const metricTileStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  padding: 'space.200',
  flexGrow: 1,
});

const subFormStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const IssuePanel = () => {
  const [data, setData] = useState<IssueContextData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState('');

  const [origProductId, setOrigProductId] = useState('');
  const [origBorrowerName, setOrigBorrowerName] = useState('');
  const [origBorrowerEmail, setOrigBorrowerEmail] = useState('');
  const [origPrincipal, setOrigPrincipal] = useState('3000000');
  const [origTenor, setOrigTenor] = useState('3');

  const [payAmount, setPayAmount] = useState('500000');
  const [restructureTenor, setRestructureTenor] = useState('6');
  const [restructureRate, setRestructureRate] = useState('18');
  const [confirmWriteOff, setConfirmWriteOff] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getIssueContext')) as IssueContextData;
      setData(res);
      if (!selectedId && res.availableAccounts.length > 0) {
        setSelectedId(res.availableAccounts[0].id);
      }
      if (!origProductId && res.products && res.products.length > 0) {
        setOrigProductId(res.products[0].id);
        setOrigTenor(String(res.products[0].defaultTenorMonths || 3));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const runAction = async (fn: string, payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = (await invoke(fn, payload)) as { ok?: boolean; error?: string };
      if (res && res.ok === false) {
        setFeedback({ type: 'error', text: res.error || 'Action failed' });
      } else {
        setFeedback({ type: 'success', text: successMsg });
        setConfirmWriteOff(false);
        await load();
      }
    } catch (err) {
      setFeedback({ type: 'error', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <Box xcss={cardStyle}>
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text color="color.text.subtle">Loading live Crediq Core telemetry...</Text>
        </Inline>
      </Box>
    );
  }

  if (data?.error) {
    return (
      <SectionMessage appearance="warning" title="Crediq Core Not Connected">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  const acc = data?.account;

  if (!acc) {
    const accountOptions = (data?.availableAccounts || []).map((a) => ({
      label: `${a.id.slice(0, 14)} · ${a.borrowerName} (${a.state} · ${formatIDR(a.principal)})`,
      value: a.id,
    }));
    const productOptions = (data?.products || []).map((p) => ({
      label: `${p.name} (${p.repaymentStructure} · ${p.interestRatePercent}% p.a.)`,
      value: p.id,
    }));

    return (
      <Box xcss={cardStyle}>
        <Stack space="space.150">
          {feedback && (
            <SectionMessage appearance={feedback.type}>
              <Text>{feedback.text}</Text>
            </SectionMessage>
          )}

          <Tabs id="crediq-unlinked-tabs">
            <TabList>
              <Tab>Link Existing Account</Tab>
              <Tab>Originate New Loan</Tab>
            </TabList>

            <TabPanel>
              <Stack space="space.150">
                <Text color="color.text.subtle">
                  Link this Jira ticket to a live Crediq Credit Account (or include a 26-char Crediq
                  ULID in the issue summary for automatic detection).
                </Text>
                <Label labelFor="account-select">Select Live Credit Account</Label>
                <Select
                  inputId="account-select"
                  options={accountOptions}
                  value={accountOptions.find((o) => o.value === selectedId) || null}
                  onChange={(opt) => setSelectedId(opt ? String(opt.value) : '')}
                />
                <Box>
                  <Button
                    appearance="primary"
                    isDisabled={!selectedId || busy}
                    onClick={() =>
                      void runAction(
                        'linkAccount',
                        { accountId: selectedId },
                        'Linked Crediq account & synced JQL status label.'
                      )
                    }
                  >
                    Link Account to Issue
                  </Button>
                </Box>
              </Stack>
            </TabPanel>

            <TabPanel>
              <Stack space="space.150">
                <Text color="color.text.subtle">
                  Originate a new PENDING credit account in Crediq Core and auto-link it to this
                  Jira ticket.
                </Text>
                <Label labelFor="orig-product">Credit Product</Label>
                <Select
                  inputId="orig-product"
                  options={productOptions}
                  value={productOptions.find((o) => o.value === origProductId) || null}
                  onChange={(opt) => {
                    const id = opt ? String(opt.value) : '';
                    setOrigProductId(id);
                    const matched = (data?.products || []).find((p) => p.id === id);
                    if (matched) setOrigTenor(String(matched.defaultTenorMonths || 3));
                  }}
                />
                <Inline space="space.150" shouldWrap>
                  <Box>
                    <Label labelFor="orig-name">Borrower Name</Label>
                    <Textfield
                      id="orig-name"
                      placeholder="PT Fintech Demo"
                      value={origBorrowerName}
                      onChange={(e) => setOrigBorrowerName(e.target.value)}
                    />
                  </Box>
                  <Box>
                    <Label labelFor="orig-email">Borrower Email</Label>
                    <Textfield
                      id="orig-email"
                      placeholder="Enter borrower email"
                      value={origBorrowerEmail}
                      onChange={(e) => setOrigBorrowerEmail(e.target.value)}
                    />
                  </Box>
                </Inline>
                <Inline space="space.150" shouldWrap>
                  <Box>
                    <Label labelFor="orig-principal">Principal / Limit (IDR)</Label>
                    <Textfield
                      id="orig-principal"
                      value={origPrincipal}
                      onChange={(e) => setOrigPrincipal(e.target.value)}
                    />
                  </Box>
                  <Box>
                    <Label labelFor="orig-tenor">Tenor (Months)</Label>
                    <Textfield
                      id="orig-tenor"
                      value={origTenor}
                      onChange={(e) => setOrigTenor(e.target.value)}
                    />
                  </Box>
                </Inline>
                <Box>
                  <Button
                    appearance="primary"
                    isDisabled={!origProductId || !origBorrowerName.trim() || busy}
                    onClick={() =>
                      void runAction(
                        'originateAccount',
                        {
                          productId: origProductId,
                          borrowerName: origBorrowerName,
                          borrowerEmail: origBorrowerEmail,
                          principal: Number(origPrincipal),
                          tenorMonths: Number(origTenor),
                        },
                        'Originated PENDING credit account & linked to Jira issue.'
                      )
                    }
                  >
                    Originate Credit Account (PENDING)
                  </Button>
                </Box>
              </Stack>
            </TabPanel>
          </Tabs>
        </Stack>
      </Box>
    );
  }

  const recoveryRatio =
    acc.principal > 0 ? Math.min(1, Math.max(0, acc.paidPrincipal / acc.principal)) : 0;

  const scheduleHead = {
    cells: [
      { key: 'num', content: '#' },
      { key: 'due', content: 'Due Date' },
      { key: 'prin', content: 'Principal' },
      { key: 'int', content: 'Interest' },
      { key: 'state', content: 'State' },
    ],
  };

  const scheduleRows = (data?.schedules || []).slice(0, 6).map((s) => ({
    key: `row-${s.installmentNumber}`,
    cells: [
      { key: 'num', content: String(s.installmentNumber) },
      { key: 'due', content: s.dueDate },
      { key: 'prin', content: formatIDR(s.expectedPrincipal) },
      { key: 'int', content: formatIDR(s.expectedInterest) },
      {
        key: 'state',
        content: (
          <Lozenge appearance={s.state === 'PAID' ? 'success' : 'default'}>{s.state}</Lozenge>
        ),
      },
    ],
  }));

  return (
    <Box xcss={panelWrapStyle}>
      <Stack space="space.250">
        {feedback && (
          <SectionMessage appearance={feedback.type}>
            <Text>{feedback.text}</Text>
          </SectionMessage>
        )}

        {/* Account Header & Telemetry Card */}
        <Box xcss={headerStyle}>
          <Stack space="space.200">
            <Inline spread="space-between" alignBlock="center" space="space.150" shouldWrap>
              <Stack space="space.100">
                <Inline space="space.150" alignBlock="center">
                  <Heading as="h4">{acc.borrowerName}</Heading>
                  <Lozenge appearance={stateAppearance(acc.state)} isBold>
                    {acc.state}
                  </Lozenge>
                </Inline>
                <Inline space="space.150" alignBlock="center" shouldWrap>
                  <Code>{acc.id}</Code>
                  <TagGroup>
                    <Tag text={acc.repaymentStructure.replace(/_/g, ' ')} />
                    <Tag text={`${acc.interestRatePercent}% p.a.`} />
                    {acc.ojkCapEnabled && <Tag text="OJK 100% Cap" color="greenLight" />}
                  </TagGroup>
                </Inline>
              </Stack>
              <ButtonGroup>
                <Button appearance="subtle" isDisabled={busy} onClick={() => void load()}>
                  Refresh Live
                </Button>
                <Button
                  appearance="subtle"
                  isDisabled={busy}
                  onClick={() => void runAction('unlinkAccount', {}, 'Unlinked account.')}
                >
                  Change
                </Button>
              </ButtonGroup>
            </Inline>

            <Inline space="space.150" shouldWrap>
              <Box xcss={metricTileStyle}>
                <Stack space="space.050">
                  <Text color="color.text.subtlest">PRINCIPAL</Text>
                  <Heading as="h4">{formatIDR(acc.principal)}</Heading>
                </Stack>
              </Box>
              <Box xcss={metricTileStyle}>
                <Stack space="space.050">
                  <Text color="color.text.subtlest">OUTSTANDING</Text>
                  <Heading as="h4">{formatIDR(acc.eodBalancePrincipal)}</Heading>
                </Stack>
              </Box>
              <Box xcss={metricTileStyle}>
                <Stack space="space.050">
                  <Text color="color.text.subtlest">PAID PRINCIPAL</Text>
                  <Heading as="h4">{formatIDR(acc.paidPrincipal)}</Heading>
                </Stack>
              </Box>
              <Box xcss={metricTileStyle}>
                <Stack space="space.050">
                  <Text color="color.text.subtlest">DAYS PAST DUE</Text>
                  <Box>
                    <Badge appearance={acc.daysPastDue > 0 ? 'important' : 'default'}>
                      {acc.daysPastDue}
                    </Badge>
                  </Box>
                </Stack>
              </Box>
            </Inline>

            <Stack space="space.075">
              <Inline spread="space-between">
                <Text color="color.text.subtle">Principal Recovery</Text>
                <Text color="color.text.subtle">{Math.round(recoveryRatio * 100)}%</Text>
              </Inline>
              <ProgressBar value={recoveryRatio} appearance="success" />
            </Stack>
          </Stack>
        </Box>

        {/* Bi-Directional Servicing Actions Card */}
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Inline spread="space-between" alignBlock="center" space="space.150" shouldWrap>
              <Heading as="h5">Core Ledger Actions (Auto-Syncs Jira Status & JQL Labels)</Heading>
              <ButtonGroup>
                {acc.state === 'PENDING' && (
                  <Button
                    appearance="primary"
                    isDisabled={busy}
                    onClick={() =>
                      void runAction(
                        'disburseAccount',
                        { accountId: acc.id },
                        'Loan disbursed, Jira transitioned to Done & audit comment posted.'
                      )
                    }
                  >
                    Disburse Loan
                  </Button>
                )}
                {(acc.state === 'ACTIVE' || acc.state === 'OVERDUE') && (
                  <Button
                    appearance="warning"
                    isDisabled={busy}
                    onClick={() =>
                      void runAction(
                        'toggleFreeze',
                        { accountId: acc.id, action: 'freeze' },
                        'Account frozen, label crediq-frozen synced & Jira moved to In Progress.'
                      )
                    }
                  >
                    Freeze Account
                  </Button>
                )}
                {acc.state === 'FROZEN' && (
                  <Button
                    appearance="primary"
                    isDisabled={busy}
                    onClick={() =>
                      void runAction(
                        'toggleFreeze',
                        { accountId: acc.id, action: 'unfreeze' },
                        'Account unfrozen, label crediq-active synced & Jira transitioned to Done.'
                      )
                    }
                  >
                    Unfreeze Account
                  </Button>
                )}
                {(acc.state === 'ACTIVE' || acc.state === 'OVERDUE') &&
                  acc.repaymentStructure !== 'STATEMENT_BASED' &&
                  acc.eodBalancePrincipal > 0 && (
                    <Button
                      isDisabled={busy}
                      onClick={() =>
                        void runAction(
                          'earlySettleAccount',
                          { accountId: acc.id, amount: acc.eodBalancePrincipal },
                          'Early settlement completed, Jira transitioned to Done & audit comment posted.'
                        )
                      }
                    >
                      Early Settle
                    </Button>
                  )}
              </ButtonGroup>
            </Inline>

            {(acc.state === 'ACTIVE' || acc.state === 'OVERDUE') && (
              <Stack space="space.200">
                <Box xcss={subFormStyle}>
                  <Inline space="space.200" alignBlock="end" shouldWrap>
                    <Box>
                      <Label labelFor="pay-amount">Quick Payment (IDR)</Label>
                      <Textfield
                        id="pay-amount"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                      />
                    </Box>
                    <Button
                      appearance="primary"
                      isDisabled={busy}
                      onClick={() =>
                        void runAction(
                          'recordPayment',
                          {
                            accountId: acc.id,
                            amount: Number(payAmount),
                            reference: `JIRA-${data?.issueKey || 'OPS'}`,
                          },
                          'Payment allocated via waterfall & audit comment posted.'
                        )
                      }
                    >
                      Record Payment
                    </Button>
                  </Inline>
                </Box>

                <Box xcss={subFormStyle}>
                  <Inline space="space.200" alignBlock="end" shouldWrap>
                    <Box>
                      <Label labelFor="res-tenor">Restructure Tenor (mo)</Label>
                      <Textfield
                        id="res-tenor"
                        value={restructureTenor}
                        onChange={(e) => setRestructureTenor(e.target.value)}
                      />
                    </Box>
                    <Box>
                      <Label labelFor="res-rate">New Rate (% p.a.)</Label>
                      <Textfield
                        id="res-rate"
                        value={restructureRate}
                        onChange={(e) => setRestructureRate(e.target.value)}
                      />
                    </Box>
                    <Button
                      isDisabled={busy}
                      onClick={() =>
                        void runAction(
                          'restructureAccount',
                          {
                            accountId: acc.id,
                            newTenorMonths: Number(restructureTenor),
                            newAnnualRatePercent: Number(restructureRate),
                          },
                          'Loan restructured, Jira transitioned to Done & audit comment posted.'
                        )
                      }
                    >
                      Restructure
                    </Button>
                  </Inline>
                </Box>
              </Stack>
            )}

            {(acc.state === 'OVERDUE' || acc.state === 'DEFAULT') && acc.eodBalancePrincipal > 0 && (
              <Box xcss={subFormStyle}>
                <Stack space="space.150">
                  <Checkbox
                    label="Confirm irreversible balance-sheet write-off"
                    isChecked={confirmWriteOff}
                    onChange={(e) => setConfirmWriteOff(Boolean(e.target.checked))}
                  />
                  <Box>
                    <Button
                      appearance="danger"
                      isDisabled={!confirmWriteOff || busy}
                      onClick={() =>
                        void runAction(
                          'writeOffAccount',
                          { accountId: acc.id, amount: acc.eodBalancePrincipal },
                          'Account written off, label crediq-written-off synced & Jira closed.'
                        )
                      }
                    >
                      Execute Write-Off ({formatIDR(acc.eodBalancePrincipal)})
                    </Button>
                  </Box>
                </Stack>
              </Box>
            )}
          </Stack>
        </Box>

        {/* Repayment Schedule Card */}
        {scheduleRows.length > 0 && (
          <Box xcss={cardStyle}>
            <Stack space="space.150">
              <Heading as="h5">Repayment Schedule ({data?.schedules.length} installments)</Heading>
              <DynamicTable head={scheduleHead} rows={scheduleRows} />
            </Stack>
          </Box>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanel />
  </React.StrictMode>
);
