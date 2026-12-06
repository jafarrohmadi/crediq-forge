import api, { storage } from '@forge/api';
import crypto from 'crypto';

export const DEFAULT_BASE_URL = 'https://crediq.id';
export const DEFAULT_COMPANY_ID = '';

const CONFIG_KEY = 'crediq:config';
const PASSWORD_SECRET_KEY = 'crediq:operator_password';
const TOKEN_SECRET_KEY = 'crediq:jwt_token';

export interface CrediqConfig {
  baseUrl: string;
  companyId: string;
  operatorEmail: string;
  watchdogProjectKey: string;
  credentialsConfigured: boolean;
}

export interface CrediqProduct {
  id: string;
  name: string;
  repaymentStructure: string;
  interestType: string;
  interestRatePercent: number;
  defaultTenorMonths: number;
}

export interface CrediqJournalLine {
  glAccountCode: string;
  entryType: string;
  amount: number;
}

export interface CrediqJournalEntry {
  id: string;
  accountId: string;
  entryDate: string;
  description: string;
  lines: CrediqJournalLine[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

export interface CrediqAccount {
  id: string;
  userId: string;
  borrowerName: string;
  productVersionId: string;
  repaymentStructure: string;
  interestType: string;
  interestRatePercent: number;
  state: string;
  principal: number;
  creditLimit: number;
  eodBalancePrincipal: number;
  paidPrincipal: number;
  dueInterest: number;
  paidInterest: number;
  dueFee: number;
  duePenalty: number;
  daysPastDue: number;
  ojkCapEnabled: boolean;
  createdAt: string;
}

export interface CrediqScheduleRow {
  installmentNumber: number;
  dueDate: string;
  expectedPrincipal: number;
  expectedInterest: number;
  dueFee: number;
  duePenalty: number;
  paidPrincipal: number;
  paidInterest: number;
  state: string;
}

export interface CrediqReconciliation {
  balanced: boolean;
  totalDebits: string;
  totalCredits: string;
  drift: string;
  entryCount: number;
}

export interface CrediqFundingSource {
  id: string;
  name: string;
  type: string;
  currencyCode: string;
  totalFacilityLimit: number;
  utilizedFacility: number;
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export async function getConfig(): Promise<CrediqConfig> {
  const saved = (await storage.get(CONFIG_KEY)) as Partial<CrediqConfig> | undefined;
  const secret = await storage.getSecret(PASSWORD_SECRET_KEY);
  return {
    baseUrl: (saved?.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, ''),
    companyId: saved?.companyId || DEFAULT_COMPANY_ID,
    operatorEmail: saved?.operatorEmail || '',
    watchdogProjectKey: saved?.watchdogProjectKey || '',
    credentialsConfigured: Boolean(secret),
  };
}

export async function saveConfig(input: {
  baseUrl: string;
  companyId: string;
  operatorEmail: string;
  watchdogProjectKey?: string;
  operatorPasscode?: string;
}): Promise<CrediqConfig> {
  const existing = (await storage.get(CONFIG_KEY)) as Partial<CrediqConfig> | undefined;
  const cleanUrl = (input.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/$/, '');
  const cleanCompany = (input.companyId || DEFAULT_COMPANY_ID).trim();
  const cleanEmail = (input.operatorEmail || '').trim();
  const cleanProject =
    input.watchdogProjectKey !== undefined
      ? input.watchdogProjectKey.trim().toUpperCase()
      : existing?.watchdogProjectKey || '';

  await storage.set(CONFIG_KEY, {
    baseUrl: cleanUrl,
    companyId: cleanCompany,
    operatorEmail: cleanEmail,
    watchdogProjectKey: cleanProject,
  });

  if (input.operatorPasscode && input.operatorPasscode.trim().length > 0) {
    await storage.setSecret(PASSWORD_SECRET_KEY, input.operatorPasscode);
  }
  // Always clear cached token on settings save so next request re-authenticates and syncs company_id
  await storage.deleteSecret(TOKEN_SECRET_KEY);

  return getConfig();
}

async function authenticate(cfg: CrediqConfig): Promise<string | null> {
  const password = await storage.getSecret(PASSWORD_SECRET_KEY);
  if (!cfg.operatorEmail || !password) {
    return null;
  }

  const res = await api.fetch(`${cfg.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cfg.operatorEmail, password }),
  });

  if (!res.ok) {
    return null;
  }

  const body = (await res.json()) as { token?: string; user?: { company_id?: string } };
  if (!body.token) return null;

  await storage.setSecret(TOKEN_SECRET_KEY, body.token);
  if (body.user?.company_id && body.user.company_id !== cfg.companyId) {
    cfg.companyId = body.user.company_id;
    await storage.set(CONFIG_KEY, {
      baseUrl: cfg.baseUrl,
      companyId: body.user.company_id,
      operatorEmail: cfg.operatorEmail,
      watchdogProjectKey: cfg.watchdogProjectKey,
    });
  }
  return body.token;
}

async function getToken(cfg: CrediqConfig, forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const cached = await storage.getSecret(TOKEN_SECRET_KEY);
    if (typeof cached === 'string' && cached.length > 0) {
      return cached;
    }
  }
  return authenticate(cfg);
}

export async function crediqRequest<T>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
  requireAuth = true
): Promise<ApiResult<T>> {
  const cfg = await getConfig();
  let token = requireAuth ? await getToken(cfg, !cfg.companyId) : null;

  if (requireAuth && !token) {
    return {
      ok: false,
      status: 401,
      data: null,
      error: 'Crediq operator credentials not configured. Open Jira Settings → Apps → Crediq Core Settings to connect.',
    };
  }

  const execute = async (authToken: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.companyId) {
      headers['X-Company-Id'] = cfg.companyId;
    }
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    if (method !== 'GET') {
      headers['X-Idempotency-Key'] = crypto.randomUUID();
    }

    return api.fetch(`${cfg.baseUrl}${path}`, {
      method,
      headers,
      body: method !== 'GET' && body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  let res = await execute(token);
  if (requireAuth && res.status === 401) {
    token = await getToken(cfg, true);
    if (token) {
      res = await execute(token);
    }
  }

  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  const envelope = parsed as { data?: T; message?: string; error?: string } | null;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: envelope?.message || envelope?.error || `Crediq API returned HTTP ${res.status}`,
    };
  }

  const data = (envelope && 'data' in envelope ? envelope.data : parsed) as T;
  return { ok: true, status: res.status, data };
}

function mapAccount(a: Record<string, unknown>): CrediqAccount {
  const orig = Number(a.original_principal || 0);
  const limit = Number(a.credit_limit || 0);
  const rate = Number(a.interest_rate || 0);
  const ratePct = rate > 0 && rate <= 1 ? Number((rate * 100).toFixed(2)) : rate;
  const meta =
    a.metadata && typeof a.metadata === 'object' ? (a.metadata as Record<string, unknown>) : null;

  return {
    id: String(a.id || ''),
    userId: String(a.user_id || ''),
    borrowerName: String(meta?.borrower_name || a.user_id || 'Borrower'),
    productVersionId: String(a.product_version_id || ''),
    repaymentStructure: String(a.repayment_structure || 'INSTALLMENT_BASED'),
    interestType: String(a.interest_type || 'DECLINING_BALANCE'),
    interestRatePercent: ratePct,
    state: String(a.state || 'ACTIVE').toUpperCase(),
    principal: orig > 0 ? orig : limit,
    creditLimit: limit > 0 ? limit : orig,
    eodBalancePrincipal: Number(a.eod_balance_principal || 0),
    paidPrincipal: Number(a.paid_principal || 0),
    dueInterest: Number(a.due_interest || 0),
    paidInterest: Number(a.paid_interest || 0),
    dueFee: Number(a.due_fee || 0),
    duePenalty: Number(a.due_penalty || 0),
    daysPastDue: Number(a.days_past_due || 0),
    ojkCapEnabled: Boolean(a.enable_interest_penalty_cap),
    createdAt: String(a.created_at || '').slice(0, 10),
  };
}

export async function checkHealth(): Promise<ApiResult<{ status: string }>> {
  return crediqRequest<{ status: string }>('GET', '/health', undefined, false);
}

export async function listAccounts(): Promise<ApiResult<CrediqAccount[]>> {
  const res = await crediqRequest<Array<Record<string, unknown>>>('GET', '/api/v1/credit-accounts');
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return { ok: true, status: res.status, data: res.data.map(mapAccount) };
}

export async function getAccount(accountId: string): Promise<ApiResult<CrediqAccount>> {
  const res = await crediqRequest<Record<string, unknown>>(
    'GET',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}`
  );
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return { ok: true, status: res.status, data: mapAccount(res.data) };
}

export async function getSchedule(accountId: string): Promise<ApiResult<CrediqScheduleRow[]>> {
  const res = await crediqRequest<Array<Record<string, unknown>>>(
    'GET',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/schedule`
  );
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return {
    ok: true,
    status: res.status,
    data: res.data.map((s) => ({
      installmentNumber: Number(s.installment_number || 1),
      dueDate: String(s.due_date || '').slice(0, 10),
      expectedPrincipal: Number(s.expected_principal_amount ?? s.due_principal_amount ?? 0),
      expectedInterest: Number(s.expected_interest_amount ?? s.due_interest_amount ?? 0),
      dueFee: Number(s.due_fee_amount ?? 0),
      duePenalty: Number(s.due_penalty_amount ?? 0),
      paidPrincipal: Number(s.paid_principal_amount ?? 0),
      paidInterest: Number(s.paid_interest_amount ?? 0),
      state: String(s.state || 'PENDING').toUpperCase(),
    })),
  };
}

export async function getReconciliation(): Promise<ApiResult<CrediqReconciliation>> {
  const res = await crediqRequest<Record<string, unknown>>('GET', '/api/v1/reconciliation');
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return {
    ok: true,
    status: res.status,
    data: {
      balanced: Boolean(res.data.balanced),
      totalDebits: String(res.data.total_debits ?? '0.0000'),
      totalCredits: String(res.data.total_credits ?? '0.0000'),
      drift: String(res.data.drift ?? '0.0000'),
      entryCount: Number(res.data.entry_count ?? 0),
    },
  };
}

export async function listFundingSources(): Promise<ApiResult<CrediqFundingSource[]>> {
  const res = await crediqRequest<Array<Record<string, unknown>>>('GET', '/api/v1/funding');
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return {
    ok: true,
    status: res.status,
    data: res.data.map((f) => ({
      id: String(f.id || ''),
      name: String(f.name || 'Facility'),
      type: String(f.type || 'INSTITUTIONAL'),
      currencyCode: String(f.currency_code || 'IDR'),
      totalFacilityLimit: Number(f.total_facility_limit || 0),
      utilizedFacility: Number(f.utilized_facility || 0),
    })),
  };
}

export async function disburseAccount(accountId: string): Promise<ApiResult<unknown>> {
  const today = new Date().toISOString().slice(0, 10);
  return crediqRequest('POST', `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/disburse`, {
    disbursed_at: today,
  });
}

export async function recordPayment(
  accountId: string,
  amount: number,
  reference: string
): Promise<ApiResult<unknown>> {
  return crediqRequest('POST', `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/payments`, {
    amount: String(amount),
    currency_code: 'IDR',
    payment_method: 'BANK_TRANSFER',
    payment_channel: 'JIRA_OPS',
    external_reference: reference,
  });
}

export async function toggleFreezeAccount(
  accountId: string,
  action: 'freeze' | 'unfreeze'
): Promise<ApiResult<unknown>> {
  return crediqRequest(
    'PATCH',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/${action}`,
    {}
  );
}

export async function restructureAccount(
  accountId: string,
  newTenorMonths: number,
  newAnnualRatePercent: number
): Promise<ApiResult<unknown>> {
  const fraction = (newAnnualRatePercent / 100).toFixed(4);
  return crediqRequest(
    'POST',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/restructure`,
    {
      new_tenor: newTenorMonths,
      new_interest_rate: fraction,
      reamortization_strategy: 'PROPORTIONAL',
    }
  );
}

export async function compareTenors(input: {
  principal: number;
  annualRatePercent: number;
  interestType?: string;
  tenors?: number[];
}): Promise<ApiResult<unknown>> {
  return crediqRequest(
    'POST',
    '/public/v1/compare-tenors',
    {
      principal: String(input.principal),
      annual_rate: String(input.annualRatePercent / 100),
      interest_type: input.interestType || 'DECLINING_BALANCE',
      tenors: input.tenors || [3, 6, 12, 24],
    },
    false
  );
}

export async function listProducts(): Promise<ApiResult<CrediqProduct[]>> {
  const res = await crediqRequest<Array<Record<string, unknown>>>('GET', '/api/v1/products');
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return {
    ok: true,
    status: res.status,
    data: res.data.map((p) => {
      const rate = Number(p.interest_rate || 0);
      const ratePct = rate > 0 && rate <= 1 ? Number((rate * 100).toFixed(2)) : rate;
      return {
        id: String(p.id || ''),
        name: String(p.name || 'Credit Product'),
        repaymentStructure: String(p.repayment_structure || 'INSTALLMENT_BASED'),
        interestType: String(p.interest_type || 'DECLINING_BALANCE'),
        interestRatePercent: ratePct,
        defaultTenorMonths: Number(p.repayment_number_of_installments || p.max_tenor || 6),
      };
    }),
  };
}

export async function originateAccount(input: {
  productId: string;
  borrowerName: string;
  borrowerEmail: string;
  principal: number;
  tenorMonths?: number;
}): Promise<ApiResult<{ id: string; state?: string }>> {
  const userId =
    input.borrowerEmail.trim() ||
    input.borrowerName.trim().toLowerCase().replace(/\s+/g, '.') ||
    'jira-borrower';
  return crediqRequest<{ id: string; state?: string }>('POST', '/api/v1/credit-accounts', {
    credit_product_id: input.productId,
    user_id: userId,
    currency_code: 'IDR',
    credit_limit: String(input.principal),
    billing_cycle_date: 1,
    metadata: {
      borrower_name: input.borrowerName.trim() || userId,
      borrower_email: input.borrowerEmail.trim(),
      tenor_months: input.tenorMonths || 6,
      source: 'jira-forge',
    },
  });
}

export async function listJournalEntries(): Promise<ApiResult<CrediqJournalEntry[]>> {
  const res = await crediqRequest<Array<Record<string, unknown>>>('GET', '/api/v1/journal-entries');
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, status: res.status, data: null, error: res.error };
  }
  return {
    ok: true,
    status: res.status,
    data: res.data.map((j) => {
      const rawLines = Array.isArray(j.lines) ? (j.lines as Array<Record<string, unknown>>) : [];
      const lines: CrediqJournalLine[] = rawLines.map((l) => ({
        glAccountCode: String(l.gl_account_code || l.account_code || 'GL'),
        entryType: String(l.entry_type || 'DEBIT').toUpperCase(),
        amount: Number(l.amount ?? l.debit ?? l.credit ?? 0),
      }));
      const totalDebit = lines
        .filter((l) => l.entryType === 'DEBIT')
        .reduce((s, l) => s + l.amount, 0);
      const totalCredit = lines
        .filter((l) => l.entryType === 'CREDIT')
        .reduce((s, l) => s + l.amount, 0);
      return {
        id: String(j.id || ''),
        accountId: String(j.account_id || j.credit_account_id || ''),
        entryDate: String(j.entry_date || j.created_at || '').slice(0, 10),
        description: String(j.description || 'Core GL Entry'),
        lines,
        totalDebit,
        totalCredit,
        balanced: Math.abs(totalDebit - totalCredit) < 0.01,
      };
    }),
  };
}

export async function earlySettleAccount(
  accountId: string,
  amount: number,
  reference: string
): Promise<ApiResult<unknown>> {
  return crediqRequest(
    'POST',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/early-settle`,
    {
      amount: String(amount),
      payment_method: 'BANK_TRANSFER',
      payment_channel: 'JIRA_OPS',
      external_reference: reference,
    }
  );
}

export async function writeOffAccount(
  accountId: string,
  amount: number
): Promise<ApiResult<unknown>> {
  return crediqRequest(
    'POST',
    `/api/v1/credit-accounts/${encodeURIComponent(accountId)}/write-off`,
    {
      written_off_amount: amount,
    }
  );
}
