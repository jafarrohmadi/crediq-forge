import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tag,
  Text,
  xcss,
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

const outerCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.300',
});

const tileStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  padding: 'space.200',
  width: '100%',
});

const ConfluenceGlMacro = () => {
  const [data, setData] = useState<SnapshotData | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const load = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getPortfolioSummary')) as SnapshotData;
      setData(res);
      setLastSyncedAt(new Date().toLocaleString());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return (
      <Box xcss={outerCardStyle}>
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text color="color.text.subtle">Loading Crediq Live GL & Portfolio Audit Snapshot...</Text>
        </Inline>
      </Box>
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
    <Box xcss={outerCardStyle}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center" shouldWrap>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h3">Crediq Live Double-Entry GL & Portfolio Audit Snapshot</Heading>
              {rec && (
                <Lozenge appearance={rec.balanced ? 'success' : 'removed'} isBold>
                  {rec.balanced ? 'BALANCED · 0.0000 DRIFT' : `DRIFT ${rec.drift}`}
                </Lozenge>
              )}
            </Inline>
            <Text color="color.text.subtle">
              Real-time ledger telemetry synced directly from Crediq Core
              {lastSyncedAt ? ` · Last synced: ${lastSyncedAt}` : ''}.
            </Text>
          </Stack>
          <Button appearance="subtle" isDisabled={loading} onClick={() => void load()}>
            {loading ? 'Refreshing...' : 'Refresh Live'}
          </Button>
        </Inline>

        <Inline grow="fill" alignBlock="stretch" space="space.200">
          <Box xcss={tileStyle}>
            <Stack space="space.075">
              <Text color="color.text.subtlest">TOTAL ACCOUNTS</Text>
              <Heading as="h3">{accounts.length}</Heading>
              <Text color="color.text.subtle">{activeCount} active servicing</Text>
            </Stack>
          </Box>
          <Box xcss={tileStyle}>
            <Stack space="space.075">
              <Text color="color.text.subtlest">ACTIVE / FROZEN / OVERDUE</Text>
              <Heading as="h3">
                {activeCount} / {frozenCount} / {overdueCount}
              </Heading>
              <Text color="color.text.subtle">
                {overdueCount === 0 ? 'Zero delinquency' : 'Attention required'}
              </Text>
            </Stack>
          </Box>
          <Box xcss={tileStyle}>
            <Stack space="space.075">
              <Text color="color.text.subtlest">NET OUTSTANDING</Text>
              <Heading as="h3">{formatIDR(totalOutstanding)}</Heading>
              <Text color="color.text.subtle">Remaining unpaid principal</Text>
            </Stack>
          </Box>
          <Box xcss={tileStyle}>
            <Stack space="space.075">
              <Text color="color.text.subtlest">DOUBLE-ENTRY GL</Text>
              <Heading as="h3">{rec ? `${rec.entryCount} entries` : '—'}</Heading>
              <Text color="color.text.subtle">
                {rec ? `Total Debits ${formatIDR(rec.totalDebits)}` : '—'}
              </Text>
            </Stack>
          </Box>
        </Inline>

        {(data?.fundingSources || []).length > 0 && (
          <Stack space="space.100">
            <Heading as="h5">Liquidity Facilities</Heading>
            {(data?.fundingSources || []).map((f) => {
              const ratio =
                f.totalFacilityLimit > 0
                  ? Math.min(1, Math.max(0, f.utilizedFacility / f.totalFacilityLimit))
                  : 0;
              return (
                <Stack key={f.id} space="space.050">
                  <Inline spread="space-between" alignBlock="center" shouldWrap>
                    <Inline space="space.100" alignBlock="center">
                      <Strong>{f.name}</Strong>
                      <Tag text={f.type} />
                    </Inline>
                    <Text color="color.text.subtle">
                      Utilized {formatIDR(f.utilizedFacility)} / {formatIDR(f.totalFacilityLimit)}
                    </Text>
                  </Inline>
                  <ProgressBar value={ratio} appearance="success" />
                </Stack>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ConfluenceGlMacro />
  </React.StrictMode>
);
