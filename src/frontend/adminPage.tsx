import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Heading,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Text,
  Textfield,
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

  const handleVerify = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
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
          text: `Connected to Crediq Core (/health 200 OK · ${res.accountCount} live accounts${gl}).`,
        });
      } else {
        setStatusMsg({
          appearance: 'error',
          text: res.error || 'Unable to authenticate with Crediq Core.',
        });
      }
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
    <Stack space="space.200">
      <Heading as="h2">Crediq Core & Autonomous Watchdog Settings</Heading>
      <Text>
        Configure the live Crediq Core Lending Engine endpoint, operator credentials, and hourly GL
        Drift & Delinquency Watchdog target Jira project. Secrets are stored in Forge encrypted
        secret storage.
      </Text>

      <Lozenge appearance={configured ? 'success' : 'moved'}>
        {configured ? 'CREDENTIALS STORED' : 'SETUP REQUIRED'}
      </Lozenge>

      {statusMsg && (
        <SectionMessage appearance={statusMsg.appearance}>
          <Text>{statusMsg.text}</Text>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Label labelFor="base-url">Crediq Core Base URL</Label>
        <Textfield id="base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />

        <Label labelFor="company-id">
          Tenant Company ID (optional — auto-detected from operator sign-in)
        </Label>
        <Textfield
          id="company-id"
          placeholder="Auto-detected UUIDv4 on Verify Connection"
          value={companyId}
          onChange={(e) => setCompanyId(e.target.value)}
        />

        <Label labelFor="op-email">Operator Email</Label>
        <Textfield
          id="op-email"
          value={operatorEmail}
          onChange={(e) => setOperatorEmail(e.target.value)}
        />

        <Label labelFor="op-passcode">
          Operator Passcode {configured ? '(leave blank to keep existing secret)' : ''}
        </Label>
        <Textfield
          id="op-passcode"
          type="password"
          value={operatorPasscode}
          onChange={(e) => setOperatorPasscode(e.target.value)}
        />

        <Label labelFor="watchdog-project">
          Autonomous Watchdog Target Jira Project Key (e.g. KAN)
        </Label>
        <Textfield
          id="watchdog-project"
          value={watchdogProjectKey}
          onChange={(e) => setWatchdogProjectKey(e.target.value)}
        />
      </Stack>

      <ButtonGroup>
        <Button appearance="primary" isDisabled={saving} onClick={() => void handleSave()}>
          Save Settings
        </Button>
        <Button isDisabled={saving} onClick={() => void handleVerify()}>
          Verify Connection (/health + GL)
        </Button>
        <Button appearance="subtle" isDisabled={saving} onClick={() => void handleRunWatchdog()}>
          Run Watchdog Check Now
        </Button>
      </ButtonGroup>

      {lastWatchdog && (
        <SectionMessage appearance="information" title="Last Autonomous Watchdog Run">
          <Text>
            <Strong>{lastWatchdog.ranAt}</Strong> · Project: {lastWatchdog.projectKey || '(not set)'}{' '}
            · Checked {lastWatchdog.accountsChecked} accounts ({lastWatchdog.overdueFound} overdue) ·
            GL {lastWatchdog.glBalanced ? 'BALANCED' : `DRIFT ${lastWatchdog.glDrift}`} ·{' '}
            {lastWatchdog.note}
          </Text>
        </SectionMessage>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AdminPage />
  </React.StrictMode>
);
