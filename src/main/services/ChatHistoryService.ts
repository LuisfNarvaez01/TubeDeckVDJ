import type { ChatHistoryDaySummary, ChatMessage } from '../../shared/types';

export type ChatClearReason = 'startup' | 'shutdown' | 'day-change' | 'manual';

export interface ChatHistoryDb {
  queryAll<T extends Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  queryOne<T extends Record<string, unknown>>(sql: string, params?: unknown[]): T | null;
  run(sql: string, params?: unknown[], autoSave?: boolean): void;
  transaction?<T>(fn: () => T): T;
  getSetting<T>(key: string, fallback: T): T;
  setSetting<T>(key: string, value: T): void;
}

export interface ChatHistoryOptions {
  now?: () => number;
}

const SETTING_CLEARED_BEFORE = 'chat.clearedBeforeAt';
const SETTING_ACTIVE_DAY = 'chat.activeDay';
const PROVISIONAL_MATCH_WINDOW_MS = 15_000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const safeOffset = (offset: number): number => Number.isSafeInteger(offset) && offset >= 0 ? Math.min(offset, 1_000_000) : 0;
export function isChatHistoryDay(day: string): boolean {
  return DAY_PATTERN.test(day) && formatLocalDay(new Date(`${day}T12:00:00`).getTime()) === day;
}

export function formatLocalDay(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function startOfLocalDayMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

interface NormalizedChatEntry {
  id: string;
  sender: 'dj' | 'pos';
  author: string;
  text: string;
  sentAt: string;
  sentMs: number;
  day: string;
}

export class ChatHistoryService {
  private readonly now: () => number;

  constructor(
    private readonly db: ChatHistoryDb,
    options: ChatHistoryOptions = {}
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  private normalize(msg: ChatMessage, fallbackMs: number): NormalizedChatEntry {
    const parsedMs = Date.parse(msg.at);
    const valid = Number.isFinite(parsedMs);
    const sentMs = valid ? parsedMs : fallbackMs;
    const sentAt = valid ? msg.at : new Date(sentMs).toISOString();
    const sender: 'dj' | 'pos' = msg.from === 'dj' ? 'dj' : 'pos';
    return {
      id: msg.id,
      sender,
      author: msg.author,
      text: msg.text,
      sentAt,
      sentMs,
      day: formatLocalDay(sentMs)
    };
  }

  clearActiveSession(_reason: ChatClearReason, nowMs?: number): number {
    // The cutoff is inclusive, so exclude messages already received in this millisecond.
    const currentMs = (nowMs ?? this.now()) + 1;
    const currentDay = formatLocalDay(currentMs);
    this.db.setSetting(SETTING_CLEARED_BEFORE, currentMs);
    this.db.setSetting(SETTING_ACTIVE_DAY, currentDay);
    return currentMs;
  }

  getCutoffMs(nowMs?: number): number {
    const currentMs = nowMs ?? this.now();
    const currentDay = formatLocalDay(currentMs);
    const dayStartMs = startOfLocalDayMs(currentMs);
    const activeDay = this.db.getSetting<string | null>(SETTING_ACTIVE_DAY, null);
    const rawCutoff = this.db.getSetting<number>(SETTING_CLEARED_BEFORE, 0);
    const storedCutoff = typeof rawCutoff === 'number' && Number.isFinite(rawCutoff) ? rawCutoff : 0;

    if (activeDay !== currentDay) {
      const nextCutoff = Math.max(dayStartMs, storedCutoff);
      this.db.setSetting(SETTING_CLEARED_BEFORE, nextCutoff);
      this.db.setSetting(SETTING_ACTIVE_DAY, currentDay);
      return nextCutoff;
    }

    return storedCutoff;
  }

  archiveAndFilter(messages: ChatMessage[], nowMs?: number): ChatMessage[] {
    const currentMs = nowMs ?? this.now();
    this.getCutoffMs(currentMs);
    if (messages.length === 0) return [];

    const normalized = [...new Map(messages.slice(-400).map((m) => [m.id, this.normalize(m, currentMs)])).values()];
    const persist = (): void => {
      // Persist locals first; each server ID can consume exactly one provisional, once.
      for (const item of [...normalized].sort((a, b) => Number(!a.id.startsWith('dj-')) - Number(!b.id.startsWith('dj-')))) {
        if (this.db.queryOne('SELECT id FROM chat_message_archive WHERE id = ? OR provisional_id = ?', [item.id, item.id])) continue;
        const provisional = item.sender === 'dj' && !item.id.startsWith('dj-')
          ? this.db.queryOne<{ id: string; sent_ms: number }>(
            `SELECT id, sent_ms FROM chat_message_archive
             WHERE id LIKE 'dj-%' AND sender = 'dj' AND text = ? AND ABS(sent_ms - ?) <= ?
             ORDER BY ABS(sent_ms - ?), rowid LIMIT 1`,
            [item.text, item.sentMs, PROVISIONAL_MATCH_WINDOW_MS, item.sentMs])
          : null;
        const sentMs = Math.min(item.sentMs, provisional?.sent_ms ?? item.sentMs);
        if (provisional) this.db.run('DELETE FROM chat_message_archive WHERE id = ?', [provisional.id], false);
        this.db.run(
          `INSERT INTO chat_message_archive (id, day, sender, author, text, sent_at, sent_ms, provisional_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [item.id, formatLocalDay(sentMs), item.sender, item.author, item.text, item.sentAt, sentMs, provisional?.id ?? null], false);
      }
    };
    if (this.db.transaction) this.db.transaction(persist);
    else persist();
    return this.filterActive(normalized.map((item) => ({
      id: item.id, from: item.sender, author: item.author, text: item.text, at: item.sentAt
    })), currentMs);
  }

  filterActive(messages: ChatMessage[], nowMs?: number): ChatMessage[] {
    const currentMs = nowMs ?? this.now();
    const cutoffMs = this.getCutoffMs(currentMs);
    const currentDay = formatLocalDay(currentMs);
    return [...new Map(messages.map((m) => [m.id, m])).values()].flatMap((m) => {
      const row = this.db.queryOne<{ sent_ms: number; sent_at: string; day: string }>(
        'SELECT sent_ms, sent_at, day FROM chat_message_archive WHERE id = ?', [m.id]);
      if (!row || row.sent_ms < cutoffMs || row.day !== currentDay) return [];
      return [{ ...m, at: row.sent_at }];
    });
  }

  listDays(offset = 0): ChatHistoryDaySummary[] {
    const rows = this.db.queryAll<{ day: string; count: number }>(
      `SELECT day, COUNT(*) AS count
       FROM chat_message_archive
       GROUP BY day
       ORDER BY day DESC LIMIT 100 OFFSET ?`,
      [safeOffset(offset)]
    );
    return rows.map((row) => ({
      day: String(row.day),
      count: Number(row.count ?? 0)
    }));
  }

  getDayMessages(day: string, offset = 0): ChatMessage[] {
    if (!isChatHistoryDay(day)) return [];
    const rows = this.db.queryAll<{
      id: string;
      sender: string;
      author: string;
      text: string;
      sent_at: string;
    }>(
      `SELECT id, sender, author, text, sent_at
       FROM chat_message_archive
       WHERE day = ?
       ORDER BY sent_ms ASC, rowid ASC LIMIT 200 OFFSET ?`,
      [day, safeOffset(offset)]
    );
    return rows.map((row) => ({
      id: String(row.id),
      from: row.sender === 'dj' ? 'dj' : 'pos',
      author: String(row.author ?? ''),
      text: String(row.text ?? ''),
      at: String(row.sent_at ?? '')
    }));
  }
}
