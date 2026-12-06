import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  ButtonGroup,
  Heading,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

interface ConfigState {
  baseUrl: string;
  companyId: string;
  operatorEmail: string;
  credentialsConfigured: boolean;
}

const AdminPage = () => {
  const [baseUrl, setBaseUrl] = useState('https://crediq.id');
  const [companyId, setCompanyId] = useState('00000000-0000-0000-0000-000000000001');
  const [operatorEmail, setOperatorEmail] = useState('');
  const [operatorPasscode, setOperatorPasscode] = useState('');
  const [configured, setConfigured] = useState(false);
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
        setCompanyId(cfg.companyId || '00000000-0000-0000-0000-000000000001');
        setOperatorEmail(cfg.operatorEmail || '');
        setConfigured(Boolean(cfg.credentialsConfigured));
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
        operatorPasscode,
      })) as ConfigState;
      setConfigured(Boolean(saved.credentialsConfigured));
      setOperatorPasscode('');
      setStatusMsg({
        appearance: 'success',
        text: 'Crediq Core connection settings saved securely in Forge encrypted storage.',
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
        accountCount: number;
        reconciliation?: { balanced: boolean; entryCount: number } | null;
        error?: string;
      };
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

  return (
    <Stack space="space.200">
      <Heading as="h2">Crediq Core Connection Settings</Heading>
      <Text>
        Configure the live Crediq Core Lending Engine endpoint and operator credentials. Secrets are stored
        in Forge encrypted secret storage and never exposed to the browser.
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

        <Label labelFor="company-id">Tenant Company ID (X-Company-Id)</Label>
        <Textfield id="company-id" value={companyId} onChange={(e) => setCompanyId(e.target.value)} />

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
      </Stack>

      <ButtonGroup>
        <Button appearance="primary" isDisabled={saving} onClick={() => void handleSave()}>
          Save Settings
        </Button>
        <Button isDisabled={saving} onClick={() => void handleVerify()}>
          Verify Connection (/health + GL)
        </Button>
      </ButtonGroup>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AdminPage />
  </React.StrictMode>
);
