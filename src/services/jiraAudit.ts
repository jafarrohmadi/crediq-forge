import api, { route } from '@forge/api';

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
 * Creates a Jira task in the given project pre-linked to a Crediq credit account.
 */
export async function createEscalationIssue(input: {
  projectKey: string;
  summary: string;
  description: string;
}): Promise<{ ok: boolean; issueKey?: string; error?: string }> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: input.projectKey },
        issuetype: { name: 'Task' },
        summary: input.summary,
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
