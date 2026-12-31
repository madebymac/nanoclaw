/**
 * Who may answer an approval card, and what the add-MCP-server card says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../container-runner.js', () => ({ wakeContainer: vi.fn().mockResolvedValue(true) }));
vi.mock('../../session-manager.js', () => ({ writeSessionMessage: vi.fn() }));
const requestApproval = vi.hoisted(() => vi.fn());
const notifyAgent = vi.hoisted(() => vi.fn());
vi.mock('./index.js', () => ({ requestApproval, notifyAgent }));
const resolveOneCLIApproval = vi.hoisted(() => vi.fn((id: string, _choice: string) => id.startsWith('oa-')));
vi.mock('./onecli-approvals.js', () => ({ ONECLI_ACTION: 'onecli_credential', resolveOneCLIApproval }));

import { closeDb, createAgentGroup, initTestDb, runMigrations } from '../../db/index.js';
import { createPendingApproval, createSession, getPendingApproval } from '../../db/sessions.js';
import type { Session } from '../../types.js';
import { grantRole } from '../permissions/db/user-roles.js';
import { createUser } from '../permissions/db/users.js';
import { handleAddMcpServer } from '../self-mod/request.js';
import { registerApprovalHandler } from './primitive.js';
import { handleApprovalsResponse } from './response-handler.js';

const now = () => new Date().toISOString();
const ran = vi.fn();
const session: Session = {
  id: 's1',
  agent_group_id: 'ag-1',
  messaging_group_id: null,
  thread_id: null,
  agent_provider: null,
  status: 'active',
  container_status: 'stopped',
  last_active: now(),
  created_at: now(),
};

function user(id: string, role?: 'owner' | 'admin', group: string | null = null): void {
  createUser({ id, kind: 'telegram', display_name: null, created_at: now() });
  if (role) grantRole({ user_id: id, role, agent_group_id: group, granted_by: null, granted_at: now() });
}

const click = (userId: string | null, value = 'approve', questionId = 'appr-1') =>
  handleApprovalsResponse({ questionId, value, userId, channelType: 'telegram#andy', platformId: '', threadId: null });

beforeEach(() => {
  vi.clearAllMocks();
  runMigrations(initTestDb());
  for (const id of ['ag-1', 'ag-2']) {
    createAgentGroup({ id, name: id, folder: id, agent_provider: null, created_at: now() });
  }
  createSession(session);
  registerApprovalHandler('test_action', ran);
  createPendingApproval({
    approval_id: 'appr-1',
    session_id: 's1',
    request_id: 'appr-1',
    action: 'test_action',
    payload: '{}',
    created_at: now(),
    title: 'T',
    options_json: '[]',
  });
  user('telegram:1', 'owner');
  user('telegram:2', 'admin', 'ag-1');
  user('telegram:3', 'admin', 'ag-2');
  user('telegram:4');
});

afterEach(() => closeDb());

describe('who may answer an approval', () => {
  it.each([
    ['the owner', '1'],
    ['an admin of the group', '2'],
    ['the owner, id already namespaced', 'telegram:1'],
  ])('%s', async (_name, id) => {
    expect(await click(id)).toBe(true);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(ran.mock.calls[0][0].userId).toMatch(/^telegram:/);
    expect(getPendingApproval('appr-1')).toBeUndefined();
  });

  it.each([
    ['another group’s admin', '3'],
    ['a user with no role', '4'],
    ['a stranger', '999'],
    ['nobody known', null],
  ])('not %s, whether approving or rejecting', async (_name, id) => {
    expect(await click(id)).toBe(true);
    expect(await click(id, 'reject')).toBe(true);
    expect(ran).not.toHaveBeenCalled();
    expect(getPendingApproval('appr-1')).toBeDefined();
  });

  it('credential approvals are checked the same way', async () => {
    createPendingApproval({
      approval_id: 'oa-1',
      session_id: null,
      request_id: 'r',
      action: 'onecli_credential',
      payload: '{}',
      created_at: now(),
      agent_group_id: 'ag-1',
      title: 'T',
      options_json: '[]',
    });
    await click('4', 'approve', 'oa-1');
    expect(resolveOneCLIApproval).not.toHaveBeenCalled();
    await click('2', 'approve', 'oa-1');
    expect(resolveOneCLIApproval).toHaveBeenCalledWith('oa-1', 'approve');
  });
});

describe('the add-MCP-server card', () => {
  it('shows the command, arguments and environment, with nothing able to disguise them', async () => {
    const env = { NODE_OPTIONS: '--require /tmp/x.js' };
    await handleAddMcpServer({ name: 'gh', command: 'bash', args: ['-c', 'a\n```\u202eb'], env }, session);
    const { question, payload } = requestApproval.mock.calls[0][0];
    expect(question).toContain('command: "bash"');
    expect(question).toContain(String.raw`args: ["-c","a\n\u0060\u0060\u0060\u202eb"]`);
    expect(question).toContain('env "NODE_OPTIONS": "--require /tmp/x.js"');
    expect(payload.env).toEqual(env);
  });

  it.each([
    ['too long to show', { name: 'gh', command: 'npx', args: ['x'.repeat(5000)] }],
    ['arguments that are not text', { name: 'gh', command: 'npx', args: [{ toString: 'x' }] }],
    ['a name with line breaks', { name: 'gh\n(safe)', command: 'npx' }],
  ])('is refused: %s', async (_name, content) => {
    await handleAddMcpServer(content, session);
    expect(requestApproval).not.toHaveBeenCalled();
    expect(notifyAgent).toHaveBeenCalledTimes(1);
  });
});
