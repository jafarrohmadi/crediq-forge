import api, { route } from '@forge/api';

const ULID_REGEX = /\b[0-9A-HJKMNP-TV-Z]{26}\b/i;

/**
 * Posts a structured Atlassian Document Format (ADF) audit comment to a Jira issue
 * whenever a Crediq core ledger action is executed from Jira.
 */
export async function postJiraAuditComment(
  issueKey: string,
  title: string,
  details: string[]
): Promise<boolean> {
  if (!issueKey) return false;

  const content = [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: `[Crediq Core Audit] ${title}`, marks: [{ type: 'strong' }] },
      ],
    },
    {
      type: 'bulletList',
      content: details.map((line) => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: line }],
          },
        ],
      })),
    },
  ];

  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content,
      },
    }),
  });

  return res.ok;
}

/**
 * Transitions a Jira issue to a target status category ('indeterminate' for In Progress,
 * 'done' for Done) by inspecting available workflow transitions.
 */
export async function transitionJiraIssue(
  issueKey: string,
  targetCategory: 'indeterminate' | 'done'
): Promise<{ transitioned: boolean; toStatus?: string }> {
  if (!issueKey) return { transitioned: false };

  const listRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!listRes.ok) return { transitioned: false };

  const data = (await listRes.json()) as {
    transitions?: Array<{
      id: string;
      name: string;
      to?: { name?: string; statusCategory?: { key?: string } };
    }>;
  };
  const transitions = data.transitions || [];

  const match =
    transitions.find((t) => t.to?.statusCategory?.key === targetCategory) ||
    transitions.find((t) =>
      targetCategory === 'done'
        ? /done|approved|closed|resolved/i.test(t.name)
        : /progress|review|investigat/i.test(t.name)
    );

  if (!match) return { transitioned: false };

  const execRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ transition: { id: match.id } }),
  });

  return {
    transitioned: execRes.ok,
    toStatus: match.to?.name || match.name,
  };
}

/**
 * Reads a Jira issue's summary and description to auto-detect a 26-character Crediq ULID.
 */
export async function detectUlidInJiraIssue(issueKey: string): Promise<string | null> {
  if (!issueKey) return null;

  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) return null;

  const data = (await res.json()) as { fields?: { summary?: string; description?: unknown } };
  const raw = `${data.fields?.summary || ''} ${JSON.stringify(data.fields?.description || '')}`;
  const match = ULID_REGEX.exec(raw);
  return match ? match[0].toUpperCase() : null;
}

const CREDIQ_STATE_LABELS = new Set([
  'crediq-pending',
  'crediq-active',
  'crediq-frozen',
  'crediq-overdue',
  'crediq-default',
  'crediq-closed',
  'crediq-written-off',
]);

export function stateToJiraLabel(crediqState: string): string {
  const normalized = (crediqState || 'active').trim().toLowerCase().replace(/_/g, '-');
  return `crediq-${normalized}`;
}

/**
 * Syncs a JQL-searchable Crediq state label (e.g. crediq-frozen, crediq-active) on a Jira issue
 * while preserving all non-Crediq user labels.
 */
export async function syncJiraStatusLabel(
  issueKey: string,
  crediqState: string
): Promise<boolean> {
  if (!issueKey || !crediqState) return false;

  const getRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=labels`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  if (!getRes.ok) return false;

  const data = (await getRes.json()) as { fields?: { labels?: string[] } };
  const existing = Array.isArray(data.fields?.labels) ? data.fields!.labels : [];
  const nextLabel = stateToJiraLabel(crediqState);
  const preserved = existing.filter((l) => !CREDIQ_STATE_LABELS.has(l.toLowerCase()));
  if (!preserved.includes(nextLabel)) {
    preserved.push(nextLabel);
  }

  const putRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ fields: { labels: preserved } }),
  });
  return putRes.ok;
}

/**
 * Creates a Jira task in the given project pre-linked to a Crediq credit account.
 */
export async function createEscalationIssue(input: {
  projectKey: string;
  summary: string;
  description: string;
  labels?: string[];
}): Promise<{ ok: boolean; issueKey?: string; error?: string }> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: input.projectKey },
        issuetype: { name: 'Task' },
        summary: input.summary,
        ...(input.labels && input.labels.length > 0 ? { labels: input.labels } : {}),
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: input.description }],
            },
          ],
        },
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, error: `Jira HTTP ${res.status}: ${text.slice(0, 160)}` };
  }

  const data = (await res.json()) as { key?: string };
  return { ok: true, issueKey: data.key };
}
