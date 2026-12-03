/**
 * Audio transcription via whisper.cpp (nodejs-whisper).
 *
 * Called host-side after an audio attachment is written to disk. The result
 * is stored in the attachment metadata so the agent sees the transcript
 * inline rather than a path to an audio file it cannot play.
 *
 * Uses spawnSync so the caller (extractAttachmentFiles) stays synchronous.
 * Runs entirely locally — no API key or subscription required.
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

// Inline ESM script run by the spawnSync child. Uses nodejs-whisper (wraps
// whisper.cpp) to transcribe locally — no API key required.
// The 'base.en' model (~140 MB) is auto-downloaded on first use.
const WHISPER_CHILD_SCRIPT = `
import { nodewhisper } from 'nodejs-whisper';
const filePath = process.argv[2];
if (!filePath) process.exit(1);
try {
  const text = await nodewhisper(filePath, {
    modelName: 'base.en',
    autoDownloadModelName: 'base.en',
    verbose: false,
    whisperOptions: { outputInText: true, language: 'auto' },
  });
  process.stdout.write(typeof text === 'string' ? text.trim() : '');
} catch (err) {
  process.stderr.write(String(err));
  process.exit(1);
}
`;

export function transcribeAudioFileSync(filePath: string): string | null {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', WHISPER_CHILD_SCRIPT, filePath], {
    encoding: 'utf-8',
    env: process.env,
    timeout: 60_000,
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
