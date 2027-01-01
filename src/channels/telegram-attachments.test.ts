/**
 * Inbound document path through the real Telegram adapter + bridge, with only
 * Telegram's HTTP API faked: a file the bot can't download must reach the
 * agent with a reason, not as a bare filename.
 */
import { createTelegramAdapter } from '@chat-adapter/telegram';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, initTestDb, runMigrations } from '../db/index.js';
import type { InboundMessage } from './adapter.js';
import { createChatSdkBridge } from './chat-sdk-bridge.js';
import { describeTelegramDownloadError } from './telegram.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  runMigrations(initTestDb());
});

afterEach(() => {
  vi.unstubAllGlobals();
  closeDb();
});

async function receiveZip(getFile: () => Response): Promise<Record<string, unknown>> {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/getMe')) {
      return json({ ok: true, result: { id: 1, is_bot: true, first_name: 'Bot', username: 'test_bot' } });
    }
    if (url.endsWith('/getFile')) return getFile();
    if (url.includes('/file/bot')) return new Response('PK-zip-bytes');
    return json({ ok: true, result: true });
  });

  const adapter = createTelegramAdapter({ botToken: '1:test', mode: 'webhook', secretToken: 's' });
  const bridge = createChatSdkBridge({
    adapter,
    supportsThreads: false,
    describeDownloadError: describeTelegramDownloadError,
  });
  const received = new Promise<InboundMessage>((resolve) => {
    void bridge
      .setup({
        onInbound: (_platformId: string, _threadId: string | null, message: InboundMessage) => resolve(message),
        onInboundEvent: () => {},
        onMetadata: () => {},
        onAction: () => {},
      })
      .then(() =>
        adapter.handleWebhook(
          new Request('https://example.test/telegram', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 's' },
            body: JSON.stringify({
              update_id: 1,
              message: {
                message_id: 7,
                date: 1767225600,
                chat: { id: 42, type: 'private', first_name: 'A' },
                from: { id: 42, is_bot: false, first_name: 'A' },
                document: {
                  file_id: 'f1',
                  file_name: 'export.zip',
                  mime_type: 'application/zip',
                  file_size: 65_800_000,
                },
              },
            }),
          }),
        ),
      );
  });
  const content = (await received).content as { attachments: Array<Record<string, unknown>> };
  await bridge.teardown();
  return content.attachments[0];
}

describe('Telegram document attachments', () => {
  it('delivers a zip like any other file', async () => {
    const att = await receiveZip(() =>
      json({ ok: true, result: { file_id: 'f1', file_path: 'documents/export.zip' } }),
    );
    expect(Buffer.from(att.data as string, 'base64').toString()).toBe('PK-zip-bytes');
    expect(att.downloadError).toBeUndefined();
  });

  it('explains the 20 MB limit when Telegram refuses the download', async () => {
    const att = await receiveZip(() =>
      json({ ok: false, error_code: 400, description: 'Bad Request: file is too big' }, 400),
    );
    expect(att.name).toBe('export.zip');
    expect(att.data).toBeUndefined();
    expect(att.downloadError).toContain('20 MB');
  });

  it('gives a generic reason for other failures without leaking the raw error', async () => {
    const att = await receiveZip(() =>
      json({ ok: false, error_code: 400, description: 'Bad Request: secret detail' }, 400),
    );
    expect(att.downloadError).toBe('the download from the chat platform failed');
  });
});
