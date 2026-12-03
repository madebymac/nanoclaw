/**
 * Audio transcription via OpenAI Whisper API — synchronous wrapper.
 *
 * Called host-side after an audio attachment is written to disk. The result
 * is stored in the attachment metadata so the agent sees the transcript
 * inline rather than a path to an audio file it cannot play.
 *
 * Uses spawnSync so the caller (extractAttachmentFiles) stays synchronous.
 * Requires OPENAI_API_KEY in the environment (injected by the OneCLI proxy).
 * Silently returns null when the key is absent — the attachment still lands,
 * just without a transcript.
 */

import { spawnSync } from 'child_process';
import path from 'path';

import { log } from './log.js';

const AUDIO_MIME_PREFIXES = ['audio/'];
const AUDIO_TYPES = new Set(['voice', 'audio']);
const AUDIO_EXTENSIONS = new Set(['ogg', 'mp3', 'wav', 'm4a', 'mp4', 'webm']);

export function isAudioAttachment(att: Record<string, unknown>): boolean {
  if (typeof att.mimeType === 'string' && AUDIO_MIME_PREFIXES.some((p) => (att.mimeType as string).startsWith(p))) {
    return true;
  }
  if (typeof att.type === 'string' && AUDIO_TYPES.has(att.type.toLowerCase())) {
    return true;
  }
  if (typeof att.name === 'string') {
    const ext = path.extname(att.name).replace('.', '').toLowerCase();
    if (AUDIO_EXTENSIONS.has(ext)) return true;
  }
  return false;
}

// Inline ESM script run by the spawnSync child. Kept as a string to avoid
// a separate file dependency — it's intentionally tiny.
const WHISPER_CHILD_SCRIPT = `
import fs from 'fs';
import path from 'path';
const filePath = process.argv[2];
const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey || !filePath) process.exit(1);
const fileBuffer = fs.readFileSync(filePath);
const filename = path.basename(filePath);
const ext = path.extname(filename).replace('.', '').toLowerCase();
const mimeMap = { ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm' };
const mimeType = mimeMap[ext] ?? 'audio/ogg';
const form = new FormData();
form.append('model', 'whisper-1');
form.append('file', new Blob([fileBuffer], { type: mimeType }), filename);
const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + apiKey },
  body: form,
});
if (!res.ok) { process.stderr.write(await res.text()); process.exit(1); }
const data = await res.json();
process.stdout.write(data.text ?? '');
`;

export function transcribeAudioFileSync(filePath: string): string | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    log.debug('OPENAI_API_KEY not set, skipping audio transcription', { filePath });
    return null;
  }

  const result = spawnSync(process.execPath, ['--input-type=module', '-e', WHISPER_CHILD_SCRIPT, filePath], {
    encoding: 'utf-8',
    env: process.env,
    timeout: 30_000,
  });

  if (result.error) {
    log.warn('Audio transcription child process error', { filePath, error: result.error.message });
    return null;
  }
  if (result.status !== 0) {
    log.warn('Audio transcription failed', { filePath, stderr: result.stderr?.slice(0, 200) });
    return null;
  }

  const text = result.stdout?.trim();
  return text || null;
}
