import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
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
  error?: string;
}

const formatIDR = (n: number | string) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

const ProjectPage = () => {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const rows = accounts.slice(0, 20).map((a) => ({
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

  return (
    <Stack space="space.250">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h2">Crediq Portfolio & Double-Entry GL</Heading>
          <Text>Live credit accounts, liquidity headroom, and real-time trial balance from Crediq Core.</Text>
        </Stack>
        <Button appearance="primary" onClick={() => void load()}>
          Sync Live Core
        </Button>
      </Inline>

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
              <Strong>{f.name}</Strong> ({f.type}) — Limit: {formatIDR(f.totalFacilityLimit)} · Utilized:{' '}
              {formatIDR(f.utilizedFacility)}
            </Text>
          ))}
        </Stack>
      )}

      <Stack space="space.100">
        <Heading as="h4">Live Credit Accounts ({accounts.length})</Heading>
        <DynamicTable head={head} rows={rows} emptyView={<Text>No credit accounts found.</Text>} />
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPage />
  </React.StrictMode>
);
