import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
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

interface SnapshotData {
  accounts: Array<{
    id: string;
    state: string;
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

const formatIDR = (n: number | string) =>
  `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

const ConfluenceGlMacro = () => {
  const [data, setData] = useState<SnapshotData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getPortfolioSummary')) as SnapshotData;
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading Crediq Live GL & Portfolio Audit Snapshot...</Text>
      </Inline>
    );
  }

  if (data?.error) {
    return (
      <SectionMessage appearance="warning" title="Crediq Core Not Connected in Confluence">
        <Text>
          {data.error} Open Confluence Settings → Crediq Core Settings to configure your Crediq
          operator credentials for Confluence.
        </Text>
      </SectionMessage>
    );
  }

  const accounts = data?.accounts || [];
  const totalOutstanding = accounts.reduce((s, a) => s + (a.eodBalancePrincipal || 0), 0);
  const activeCount = accounts.filter((a) => a.state === 'ACTIVE').length;
  const frozenCount = accounts.filter((a) => a.state === 'FROZEN').length;
  const overdueCount = accounts.filter(
    (a) => a.daysPastDue > 0 || a.state === 'OVERDUE' || a.state === 'DEFAULT'
  ).length;
  const rec = data?.reconciliation;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h3">Crediq Live Double-Entry GL & Portfolio Audit Snapshot</Heading>
          <Text>Real-time ledger telemetry synced directly from Crediq Core (https://crediq.id).</Text>
        </Stack>
        <Button appearance="subtle" onClick={() => void load()}>
          Refresh Live
        </Button>
      </Inline>

      <Inline space="space.300" shouldWrap>
        <Box>
          <Text>Total Accounts</Text>
          <Heading as="h4">{accounts.length}</Heading>
        </Box>
        <Box>
          <Text>Active / Frozen / Overdue</Text>
          <Heading as="h4">
            {activeCount} / {frozenCount} / {overdueCount}
          </Heading>
        </Box>
        <Box>
          <Text>Net Principal Outstanding</Text>
          <Heading as="h4">{formatIDR(totalOutstanding)}</Heading>
        </Box>
        <Box>
          <Text>Trial Balance</Text>
          {rec ? (
            <Stack space="space.050">
              <Box>
                <Lozenge appearance={rec.balanced ? 'success' : 'removed'}>
                  {rec.balanced ? 'BALANCED · 0.0000 DRIFT' : `DRIFT ${rec.drift}`}
                </Lozenge>
              </Box>
              <Text>
                Σ DR {formatIDR(rec.totalDebits)} === Σ CR {formatIDR(rec.totalCredits)} ({rec.entryCount}{' '}
                entries)
              </Text>
            </Stack>
          ) : (
            <Text>—</Text>
          )}
        </Box>
      </Inline>

      {(data?.fundingSources || []).length > 0 && (
        <Stack space="space.050">
          <Heading as="h5">Liquidity Facilities</Heading>
          {(data?.fundingSources || []).map((f) => (
            <Text key={f.id}>
              <Strong>{f.name}</Strong> ({f.type}) — Limit {formatIDR(f.totalFacilityLimit)} · Utilized{' '}
              {formatIDR(f.utilizedFacility)}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ConfluenceGlMacro />
  </React.StrictMode>
);
