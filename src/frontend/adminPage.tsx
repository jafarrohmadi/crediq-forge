import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Code,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

interface WatchdogSummary {
  ranAt: string;
  projectKey: string;
  glBalanced: boolean;
  glDrift: string;
  accountsChecked: number;
  overdueFound: number;
  ticketsCreated: string[];
  note?: string;
}

interface ConfigState {
  baseUrl: string;
  companyId: string;
  operatorEmail: string;
  watchdogProjectKey: string;
  credentialsConfigured: boolean;
  lastWatchdog?: WatchdogSummary | null;
}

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
});

const sectionCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.300',
});

const AdminPage = () => {
  const [baseUrl, setBaseUrl] = useState('https://crediq.id');
  const [companyId, setCompanyId] = useState('');
  const [operatorEmail, setOperatorEmail] = useState('');
  const [operatorPasscode, setOperatorPasscode] = useState('');
  const [watchdogProjectKey, setWatchdogProjectKey] = useState('KAN');
  const [configured, setConfigured] = useState(false);
  const [lastWatchdog, setLastWatchdog] = useState<WatchdogSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    appearance: 'information' | 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    void (async () => {
      const cfg = (await invoke('getConfig')) as ConfigState;
      if (cfg) {
        setBaseUrl(cfg.baseUrl || 'https://crediq.id');
        setCompanyId(cfg.companyId || '');
        setOperatorEmail(cfg.operatorEmail || '');
        setWatchdogProjectKey(cfg.watchdogProjectKey || 'KAN');
        setConfigured(Boolean(cfg.credentialsConfigured));
        setLastWatchdog(cfg.lastWatchdog || null);
      }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = (await invoke('saveConfig', {
        baseUrl,
        companyId,
        operatorEmail,
        watchdogProjectKey,
        operatorPasscode,
      })) as ConfigState;
      setConfigured(Boolean(saved.credentialsConfigured));
      setOperatorPasscode('');
      setStatusMsg({
        appearance: 'success',
        text: 'Crediq Core connection & Watchdog settings saved securely in Forge encrypted storage.',
      });
    } catch (err) {
      setStatusMsg({ appearance: 'error', text: String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndVerify = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = (await invoke('saveConfig', {
        baseUrl,
        companyId,
        operatorEmail,
        watchdogProjectKey,
        operatorPasscode,
      })) as ConfigState;
      setConfigured(Boolean(saved.credentialsConfigured));
      setOperatorPasscode('');

      const res = (await invoke('verifyConnection')) as {
        healthOk: boolean;
        authOk: boolean;
        companyId?: string;
        accountCount: number;
        reconciliation?: { balanced: boolean; entryCount: number } | null;
        error?: string;
      };
      if (res.companyId) {
        setCompanyId(res.companyId);
      }
      if (res.healthOk && res.authOk) {
        const gl = res.reconciliation
          ? ` · GL ${res.reconciliation.balanced ? 'BALANCED' : 'DRIFT'} (${res.reconciliation.entryCount} entries)`
          : '';
        setStatusMsg({
          appearance: 'success',
          text: `Saved & connected to Crediq Core (${res.accountCount} live accounts${gl}).`,
        });
      } else {
        setStatusMsg({
          appearance: 'error',
          text: `Settings saved, but connection failed: ${res.error || 'Unable to authenticate with Crediq Core.'}`,
        });
      }
    } catch (err) {
      setStatusMsg({ appearance: 'error', text: String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleRunWatchdog = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = (await invoke('runWatchdogNow')) as WatchdogSummary;
      setLastWatchdog(res);
      setStatusMsg({
        appearance: res.glBalanced ? 'success' : 'error',
        text: `Watchdog completed: ${res.accountsChecked} accounts checked · GL ${
          res.glBalanced ? 'BALANCED' : `DRIFT ${res.glDrift}`
        } · ${res.note || ''}`,
      });
    } catch (err) {
      setStatusMsg({ appearance: 'error', text: String(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box xcss={pageWrapStyle}>
      <Stack space="space.300">
        <Box xcss={headerCardStyle}>
          <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
            <Stack space="space.100">
              <Inline space="space.150" alignBlock="center" shouldWrap>
                <Heading as="h2">Crediq Core & Autonomous Watchdog Settings</Heading>
                <Lozenge appearance={configured ? 'success' : 'moved'} isBold>
                  {configured ? 'CREDENTIALS STORED' : 'SETUP REQUIRED'}
                </Lozenge>
              </Inline>
              <Text color="color.text.subtle">
                Connect Jira & Confluence to your live Crediq Core Lending Engine. Secrets are stored
                in Forge encrypted secret storage and never exposed to browsers.
              </Text>
            </Stack>
          </Inline>
        </Box>

        {statusMsg && (
          <SectionMessage appearance={statusMsg.appearance}>
            <Text>{statusMsg.text}</Text>
          </SectionMessage>
        )}

        {/* Connection Settings Card */}
        <Box xcss={sectionCardStyle}>
          <Stack space="space.250">
            <Heading as="h4">1. Crediq Core API Connection</Heading>
            <Stack space="space.200">
              <Box>
                <Label labelFor="base-url">Crediq Core Base URL</Label>
                <Textfield id="base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
              </Box>

              <Box>
                <Label labelFor="company-id">
                  Company ID (Optional — auto-detected when you test connection)
                </Label>
                <Textfield
                  id="company-id"
                  placeholder="Leave blank to auto-detect on connection test"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                />
              </Box>

              <Box>
                <Label labelFor="op-email">Operator Email</Label>
                <Textfield
                  id="op-email"
                  value={operatorEmail}
                  onChange={(e) => setOperatorEmail(e.target.value)}
                />
              </Box>

              <Box>
                <Label labelFor="op-passcode">
                  Operator Passcode {configured ? '(leave blank to keep saved credentials)' : ''}
                </Label>
                <Textfield
                  id="op-passcode"
                  type="password"
                  value={operatorPasscode}
                  onChange={(e) => setOperatorPasscode(e.target.value)}
                />
              </Box>
            </Stack>

            <ButtonGroup>
              <Button
                appearance="primary"
                isDisabled={saving}
                onClick={() => void handleSaveAndVerify()}
              >
                {saving ? 'Saving & Testing...' : 'Save & Test Connection'}
              </Button>
              <Button isDisabled={saving} onClick={() => void handleSave()}>
                Save Only
              </Button>
            </ButtonGroup>
          </Stack>
        </Box>

        {/* Autonomous Watchdog Card */}
        <Box xcss={sectionCardStyle}>
          <Stack space="space.250">
            <Stack space="space.075">
              <Heading as="h4">2. Hourly GL & Overdue Watchdog</Heading>
              <Text color="color.text.subtle">
                Runs automatically every hour. Creates deduplicated Jira alert tickets whenever
                General Ledger drift or overdue accounts are detected.
              </Text>
            </Stack>

            <Box>
              <Label labelFor="watchdog-project">Target Jira Project Key (e.g. KAN)</Label>
              <Textfield
                id="watchdog-project"
                value={watchdogProjectKey}
                onChange={(e) => setWatchdogProjectKey(e.target.value)}
              />
            </Box>

            <ButtonGroup>
              <Button appearance="primary" isDisabled={saving} onClick={() => void handleSave()}>
                Save Project Key
              </Button>
              <Button isDisabled={saving} onClick={() => void handleRunWatchdog()}>
                Run Check Now
              </Button>
            </ButtonGroup>

            {lastWatchdog && (
              <SectionMessage appearance="information" title="Last Watchdog Check">
                <Text>
                  <Strong>
                    {Number.isNaN(Date.parse(lastWatchdog.ranAt))
                      ? lastWatchdog.ranAt
                      : new Date(lastWatchdog.ranAt).toLocaleString()}
                  </Strong>{' '}
                  · Project: <Code>{lastWatchdog.projectKey || 'not set'}</Code> · Checked{' '}
                  {lastWatchdog.accountsChecked} accounts ({lastWatchdog.overdueFound} overdue) · GL{' '}
                  <Strong>
                    {lastWatchdog.glBalanced ? 'BALANCED' : `DRIFT ${lastWatchdog.glDrift}`}
                  </Strong>{' '}
                  · {lastWatchdog.note}
                </Text>
              </SectionMessage>
            )}
          </Stack>
        </Box>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AdminPage />
  </React.StrictMode>
);
