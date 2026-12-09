import { describe, it, expect } from 'vitest';

import { isAudioAttachment } from './audio-transcription.js';

describe('isAudioAttachment', () => {
  describe('MIME type detection', () => {
    it('returns true for audio/* MIME types', () => {
      expect(isAudioAttachment({ mimeType: 'audio/ogg' })).toBe(true);
      expect(isAudioAttachment({ mimeType: 'audio/mpeg' })).toBe(true);
      expect(isAudioAttachment({ mimeType: 'audio/wav' })).toBe(true);
      expect(isAudioAttachment({ mimeType: 'audio/mp4' })).toBe(true);
    });

    it('returns false for non-audio MIME types', () => {
      expect(isAudioAttachment({ mimeType: 'image/jpeg' })).toBe(false);
      expect(isAudioAttachment({ mimeType: 'video/mp4' })).toBe(false);
      expect(isAudioAttachment({ mimeType: 'application/pdf' })).toBe(false);
    });

    it('ignores non-string mimeType', () => {
      expect(isAudioAttachment({ mimeType: 42 })).toBe(false);
      expect(isAudioAttachment({ mimeType: null })).toBe(false);
      expect(isAudioAttachment({})).toBe(false);
    });
  });

  describe('coarse type detection', () => {
    it('returns true for voice type', () => {
      expect(isAudioAttachment({ type: 'voice' })).toBe(true);
    });

    it('returns true for audio type', () => {
      expect(isAudioAttachment({ type: 'audio' })).toBe(true);
    });

    it('is case-insensitive', () => {
      expect(isAudioAttachment({ type: 'Voice' })).toBe(true);
      expect(isAudioAttachment({ type: 'AUDIO' })).toBe(true);
    });

    it('returns false for non-audio coarse types', () => {
      expect(isAudioAttachment({ type: 'photo' })).toBe(false);
      expect(isAudioAttachment({ type: 'video' })).toBe(false);
      expect(isAudioAttachment({ type: 'sticker' })).toBe(false);
      expect(isAudioAttachment({ type: 'file' })).toBe(false);
    });
  });

  describe('extension fallback', () => {
    it('returns true for known audio extensions', () => {
      expect(isAudioAttachment({ name: 'recording.ogg' })).toBe(true);
      expect(isAudioAttachment({ name: 'song.mp3' })).toBe(true);
      expect(isAudioAttachment({ name: 'clip.wav' })).toBe(true);
      expect(isAudioAttachment({ name: 'voice.m4a' })).toBe(true);
      expect(isAudioAttachment({ name: 'note.webm' })).toBe(true);
    });

    it('is case-insensitive on extension', () => {
      expect(isAudioAttachment({ name: 'recording.OGG' })).toBe(true);
      expect(isAudioAttachment({ name: 'song.MP3' })).toBe(true);
    });

    it('returns false for non-audio extensions', () => {
      expect(isAudioAttachment({ name: 'photo.jpg' })).toBe(false);
      expect(isAudioAttachment({ name: 'document.pdf' })).toBe(false);
      expect(isAudioAttachment({ name: 'archive.zip' })).toBe(false);
    });

    it('returns false for non-string name', () => {
      expect(isAudioAttachment({ name: 42 })).toBe(false);
      expect(isAudioAttachment({ name: null })).toBe(false);
    });
  });

  describe('negative cases', () => {
    it('returns false for empty object', () => {
      expect(isAudioAttachment({})).toBe(false);
    });

    it('MIME type takes priority and short-circuits', () => {
      // Even if type is non-audio, a matching MIME wins
      expect(isAudioAttachment({ mimeType: 'audio/ogg', type: 'photo' })).toBe(true);
    });
  });
});
