/**
 * Whose PRs reach the reviewer agent: the real scan against a stubbed GitHub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config.js', async () => ({
  ...(await vi.importActual<object>('../../config.js')),
  PR_REVIEW_ENABLED: true,
  PR_REVIEW_AGENT_GROUP_ID: 'ag-review',
}));
vi.mock('../../db/github-apps.js', () => ({
  getGithubAppForAgentGroup: () => ({ app_id: '1', installation_id: '2', private_key_path: '/k', api_url: null }),
}));
vi.mock('../../github-app-broker.js', () => ({
  mintInstallationToken: async () => 'ghs_test',
  fetchAppLogin: async () => 'review[bot]',
}));
vi.mock('./db.js', () => ({ getDispatch: () => undefined, recordDispatch: vi.fn() }));
const dispatchReview = vi.hoisted(() => vi.fn());
vi.mock('./dispatch.js', () => ({ dispatchReview }));

import { runPrReviewTick } from './index.js';

const REPO = 'acme/widgets';
const pull = (login: string, type: string, headRepo: string | null) => ({
  number: 7,
  title: 'A change',
  head: { sha: 'abc', repo: headRepo ? { full_name: headRepo } : null },
  user: { login, type },
  // What an attacker controls must not matter:
  body: 'Generated with [Claude Code]',
});

function github(pr: unknown, permission: string | null): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const ok = (body: unknown) => ({
        ok: true,
        status: 200,
        json: async () => body,
        text: async (): Promise<string> => '',
      });
      if (url.includes('/installation/repositories'))
        return ok({ repositories: [{ name: 'widgets', full_name: REPO, owner: { login: 'acme' } }] });
      if (url.includes('/pulls?state=open')) return ok([pr]);
      if (url.includes('/permission'))
        return permission ? ok({ permission }) : { ok: false, status: 500, text: async (): Promise<string> => '' };
      return ok([]);
    }),
  );
}

beforeEach(() => dispatchReview.mockClear());
afterEach(() => vi.unstubAllGlobals());

describe('which PRs are dispatched', () => {
  it.each([
    ['someone who can push, own branch', pull('owner', 'User', REPO), 'admin', 1],
    ['a bot on the repo’s own branch', pull('helper[bot]', 'Bot', REPO), 'none', 1],
    ['a stranger’s fork', pull('stranger', 'User', 'stranger/widgets'), 'read', 0],
    ['a bot’s fork', pull('evil[bot]', 'Bot', 'evil/widgets'), 'none', 0],
    ['a stranger using a branch already in the repo', pull('stranger', 'User', REPO), 'read', 0],
    ['a deleted fork', pull('stranger', 'User', null), 'read', 0],
    ['permission lookup failing', pull('owner', 'User', REPO), null, 0],
  ])('%s', async (_name, pr, permission, expected) => {
    github(pr, permission);
    expect(await runPrReviewTick()).toEqual({ status: 'ran', dispatched: expected });
    expect(dispatchReview).toHaveBeenCalledTimes(expected);
  });
});
