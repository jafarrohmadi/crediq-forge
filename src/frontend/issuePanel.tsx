import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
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
  Text,
  Textfield,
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
      return 'removed' as const;
    default:
      return 'default' as const;
  }
};

const IssuePanel = () => {
  const [data, setData] = useState<IssueContextData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [payAmount, setPayAmount] = useState('500000');
  const [restructureTenor, setRestructureTenor] = useState('6');
  const [restructureRate, setRestructureRate] = useState('18');
  const [feedback, setFeedback] = useState<{ type: 'information' | 'error'; text: string } | null>(
    null
  );

  const load = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getIssueContext')) as IssueContextData;
      setData(res);
      if (!selectedId && res.availableAccounts.length > 0) {
        setSelectedId(res.availableAccounts[0].id);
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
        setFeedback({ type: 'information', text: successMsg });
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
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading Crediq Core telemetry...</Text>
      </Inline>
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
    const options = (data?.availableAccounts || []).map((a) => ({
      label: `${a.id.slice(0, 14)} · ${a.borrowerName} (${a.state} · ${formatIDR(a.principal)})`,
      value: a.id,
    }));

    return (
      <Stack space="space.150">
        <Text>Link this Jira issue to a live Crediq Credit Account to inspect schedules and execute ledger actions.</Text>
        <Label labelFor="account-select">Select Credit Account</Label>
        <Select
          inputId="account-select"
          options={options}
          value={options.find((o) => o.value === selectedId) || null}
          onChange={(opt) => setSelectedId(opt ? String(opt.value) : '')}
        />
        <Button
          appearance="primary"
          isDisabled={!selectedId || busy}
          onClick={() =>
            void runAction('linkAccount', { accountId: selectedId }, 'Linked Crediq account to issue.')
          }
        >
          Link Account to Issue
        </Button>
      </Stack>
    );
  }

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
      { key: 'state', content: <Lozenge appearance={s.state === 'PAID' ? 'success' : 'default'}>{s.state}</Lozenge> },
    ],
  }));

  return (
    <Stack space="space.200">
      {feedback && (
        <SectionMessage appearance={feedback.type}>
          <Text>{feedback.text}</Text>
        </SectionMessage>
      )}

      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h4">{acc.borrowerName}</Heading>
          <Text>
            Account <Strong>{acc.id}</Strong> · {acc.repaymentStructure} · {acc.interestRatePercent}% p.a.
          </Text>
        </Stack>
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={stateAppearance(acc.state)}>{acc.state}</Lozenge>
          <Button
            appearance="subtle"
            isDisabled={busy}
            onClick={() => void runAction('unlinkAccount', {}, 'Unlinked account.')}
          >
            Change
          </Button>
        </Inline>
      </Inline>

      <Inline space="space.200">
        <Box>
          <Text>Principal</Text>
          <Heading as="h4">{formatIDR(acc.principal)}</Heading>
        </Box>
        <Box>
          <Text>Outstanding</Text>
          <Heading as="h4">{formatIDR(acc.eodBalancePrincipal)}</Heading>
        </Box>
        <Box>
          <Text>Paid Principal</Text>
          <Heading as="h4">{formatIDR(acc.paidPrincipal)}</Heading>
        </Box>
        <Box>
          <Text>DPD</Text>
          <Badge appearance={acc.daysPastDue > 0 ? 'important' : 'default'}>
            {acc.daysPastDue}
          </Badge>
        </Box>
      </Inline>

      <ButtonGroup>
        {acc.state === 'PENDING' && (
          <Button
            appearance="primary"
            isDisabled={busy}
            onClick={() =>
              void runAction(
                'disburseAccount',
                { accountId: acc.id },
                'Loan disbursed & audit comment posted to Jira.'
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
                'Account frozen & audit comment posted to Jira.'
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
                'Account unfrozen & audit comment posted to Jira.'
              )
            }
          >
            Unfreeze Account
          </Button>
        )}
        <Button appearance="subtle" isDisabled={busy} onClick={() => void load()}>
          Refresh Live
        </Button>
      </ButtonGroup>

      {(acc.state === 'ACTIVE' || acc.state === 'OVERDUE') && (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="end">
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

          <Inline space="space.100" alignBlock="end">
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
                  'Loan restructured & audit comment posted to Jira.'
                )
              }
            >
              Restructure
            </Button>
          </Inline>
        </Stack>
      )}

      {scheduleRows.length > 0 && (
        <Stack space="space.100">
          <Heading as="h5">Repayment Schedule ({data?.schedules.length} installments)</Heading>
          <DynamicTable head={scheduleHead} rows={scheduleRows} />
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanel />
  </React.StrictMode>
);
