import { describe, expect, it } from 'vitest';
import { emptyData } from '../../accounting/normalize';
import { usePrefs } from '../../store/ui';
import type { FileDeliveryAdapter } from '../../lib/saveFile';
import {
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  buildEmergencyBackupPayload,
  downloadBackup,
  exportEmergencyBackup,
  parseBackupText,
} from '../backup';

describe('backup & restore seam', () => {
  it('serializes v3 envelope and round-trips through parseBackupText while filtering non-backup prefs', () => {
    const book = emptyData();
    const prefs = { ...usePrefs.getState(), theme: 'dark' as const, density: 'compact' as const, hideAmounts: true, saveFolders: { backup: { uri: 'content://x', label: 'X' } } };
    const payload = buildBackupPayload(book, prefs, '2026-06-01T00:00:00.000Z');
    expect(payload.version).toBe(BACKUP_SCHEMA_VERSION);
    expect(payload.prefs.theme).toBe('dark');
    expect(payload.prefs.hideAmounts).toBeUndefined();
    expect(payload.prefs.saveFolders).toBeUndefined();

    const parsed = parseBackupText(JSON.stringify(payload));
    expect(parsed.summary.accountCount).toBe(book.accounts.length);
    expect(parsed.summary.hasPrefs).toBe(true);
    expect(parsed.prefs.theme).toBe('dark');
    expect(parsed.prefs.density).toBe('compact');
    expect(parsed.prefs.saveFolders).toBeUndefined();
  });

  it('rejects malformed or invalid backup JSON', () => {
    expect(() => parseBackupText('not json')).toThrow();
    expect(() => parseBackupText('{"foo":1}')).toThrow();
  });

  it('recovers both valid and corrupt raw storage in emergency backup payload', () => {
    const empty = { getItem: () => null };
    expect(buildEmergencyBackupPayload(empty)).toBeNull();

    const corrupt = {
      getItem: (k: string) => (k === 'neraca.data' ? '{broken' : JSON.stringify({ state: { theme: 'dark' } })),
    };
    const out = buildEmergencyBackupPayload(corrupt, '2026-06-01T00:00:00.000Z');
    expect(out).not.toBeNull();
    expect(out!.emergencyBackup).toBe(true);
    expect(out!.rawDataCorrupt).toBe('{broken');
    expect(out!.prefs).toEqual({ theme: 'dark' });
  });

  it('delivers regular and emergency backups through injectable FileDeliveryAdapter', async () => {
    const saved: { fileName: string; text: string }[] = [];
    const memAdapter: FileDeliveryAdapter = async ({ fileName, blob }) => {
      saved.push({ fileName, text: await blob.text() });
      return { ok: true, path: `/mem/${fileName}`, native: false };
    };

    const p1 = await downloadBackup(memAdapter);
    expect(p1).toMatch(/^\/mem\/keuanganku-cadangan-.*\.json$/);
    expect(saved).toHaveLength(1);
    expect(JSON.parse(saved[0].text).version).toBe(BACKUP_SCHEMA_VERSION);

    const notices: string[] = [];
    const fakeStorage = {
      getItem: (k: string) => (k === 'neraca.data' ? JSON.stringify({ state: { data: emptyData() } }) : null),
    };
    const p2 = await exportEmergencyBackup({ storage: fakeStorage, adapter: memAdapter, notify: (m) => notices.push(m) });
    expect(p2).toMatch(/^\/mem\/keuanganku-cadangan-darurat-.*\.json$/);
    expect(notices).toHaveLength(0);
    expect(saved).toHaveLength(2);
    expect(JSON.parse(saved[1].text).emergencyBackup).toBe(true);
  });

  it('rejects prototype-chain subtype/type keys and sanitizes corrupt profile.createdAt and tx.tags', () => {
    const raw = {
      ...emptyData(),
      profile: { name: 'A', entityName: 'B', fiscalYearStartMonth: 1, onboarded: true, createdAt: 'not-a-number' },
      accounts: [
        ...emptyData().accounts,
        { id: 'bad-sub', name: 'Bad Sub', subtype: 'toString', createdAt: 1 },
        { id: 'bad-type', name: 'Bad Type', subtype: 'unknown', type: 'toString', createdAt: 1 },
      ],
      transactions: [
        { id: 'tx-proto', type: 'toString', date: '2026-01-01', amount: 100, description: '', ref: 'X', createdAt: 1, updatedAt: 1 },
        { id: 'tx-tags', type: 'expense', date: '2026-01-02', amount: 100, accountId: 'acc-cash', categoryId: 'acc-food', description: 'OK', tags: ['a', 123, null], ref: 'Y', createdAt: 1, updatedAt: 1 },
      ],
    };
    const parsed = parseBackupText(JSON.stringify(raw));
    expect(Number.isFinite(parsed.data.profile.createdAt)).toBe(true);
    expect(parsed.data.accounts.find((a) => a.id === 'bad-sub')?.type).toBe('asset');
    expect(parsed.data.accounts.find((a) => a.id === 'bad-type')?.type).toBe('asset');
    expect(parsed.data.transactions.map((t) => t.id)).toEqual(['tx-tags']);
    expect(parsed.data.transactions[0].tags).toEqual(['a']);
  });
});
