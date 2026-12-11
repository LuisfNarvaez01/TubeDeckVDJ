import type {
  CloudQueueRow,
  CloudQueueSnapshot,
  CloudQueueSource,
  CtlErrorCode,
  ParsedCtlCommand
} from '../../shared/lantifyControl';
import type { DeckId, YouTubeTrack } from '../../shared/types';
import type { QueueItem, QueueSource } from './QueueAndAutomixEngine';

export function mapQueueSourceToCloud(source: QueueSource | undefined): CloudQueueSource {
  if (source === 'request') return 'request';
  if (source === 'lantify') return 'lantify';
  if (source === 'youtube-radio') return 'autopilot';
  return 'dj';
}

export function cleanArtistName(track: Pick<YouTubeTrack, 'channel' | 'artists'>): string {
  const first = track.artists?.[0] ?? track.channel ?? '';
  return first.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
}

export interface BuildCloudQueueInput {
  version: number;
  nowMs: number;
  paused: boolean;
  masterGain: number;
  activeTrack: YouTubeTrack | null;
  currentTimeSec: number;
  trackStartedAtMs: number;
  queue: QueueItem[];
}

export function buildCloudQueueSnapshot(input: BuildCloudQueueInput): CloudQueueSnapshot {
  const volume = Math.max(0, Math.min(100, Math.round(input.masterGain * 100)));
  const np = input.activeTrack;
  const nowPlaying = np
    ? {
        trackId: np.videoId,
        title: np.title,
        artist: cleanArtistName(np),
        durationMs: Math.max(0, Math.round((np.durationSec || 0) * 1000)),
        positionMs: Math.max(0, Math.round((input.currentTimeSec || 0) * 1000)),
        startedAt: Math.max(0, Math.round(input.trackStartedAtMs || input.nowMs))
      }
    : null;

  const upNext: CloudQueueRow[] = input.queue.slice(0, 100).map((q) => ({
    queueId: q.queueId,
    trackId: q.track.videoId,
    title: q.track.title,
    artist: cleanArtistName(q.track),
    durationMs: Math.max(0, Math.round((q.track.durationSec || 0) * 1000)),
    source: mapQueueSourceToCloud(q.source)
  }));

  return {
    version: Math.max(0, Math.floor(input.version)),
    at: Math.max(0, Math.floor(input.nowMs)),
    paused: Boolean(input.paused),
    volume,
    nowPlaying,
    upNext
  };
}

export interface RemoteCtlAdapters {
  getQueueVersion: () => number;
  bumpQueueVersion: () => number;
  getQueue: () => QueueItem[];
  findTrackById?: (trackId: string) => YouTubeTrack | null;
  getActiveTrack: () => { deck: DeckId; track: YouTubeTrack } | null;
  skipToNext: () => Promise<boolean>;
  pauseActive: () => Promise<boolean>;
  resumeActive: () => Promise<boolean>;
  setVolumePercent: (level: number) => void;
  playTrackNow: (track: YouTubeTrack) => Promise<void>;
  enqueueTrack: (track: YouTubeTrack, at: 'next' | 'end') => void;
  removeQueueItem: (queueId: string) => boolean;
  moveQueueItem: (queueId: string, toIndex: number) => boolean;
  dismissTrack: (track: YouTubeTrack) => void;
}

export async function executeRemoteCtl(
  command: ParsedCtlCommand,
  resolvedTrack: YouTubeTrack | null,
  adapters: RemoteCtlAdapters
): Promise<{ status: 'ok' | 'rejected'; error?: CtlErrorCode; queueVersion: number }> {
  const reject = (error: CtlErrorCode) => ({
    status: 'rejected' as const,
    error,
    queueVersion: adapters.getQueueVersion()
  });

  if (command.action === 'next') {
    const ok = await adapters.skipToNext();
    if (!ok) return reject('NOT_FOUND');
    adapters.bumpQueueVersion();
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'pause') {
    const ok = await adapters.pauseActive();
    if (!ok) return reject('NOT_FOUND');
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'resume') {
    const ok = await adapters.resumeActive();
    if (!ok) return reject('NOT_FOUND');
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'volume') {
    adapters.setVolumePercent(command.level);
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'play') {
    const track = resolvedTrack ?? adapters.findTrackById?.(command.trackId) ?? null;
    if (!track) return reject('NOT_FOUND');
    await adapters.playTrackNow(track);
    adapters.bumpQueueVersion();
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'enqueue') {
    const track = resolvedTrack ?? adapters.findTrackById?.(command.trackId) ?? null;
    if (!track) return reject('NOT_FOUND');
    adapters.enqueueTrack(track, command.at);
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'remove') {
    if (command.now) {
      const active = adapters.getActiveTrack();
      if (!active) return reject('NOT_FOUND');
      adapters.dismissTrack(active.track);
      await adapters.skipToNext();
      adapters.bumpQueueVersion();
      return { status: 'ok', queueVersion: adapters.getQueueVersion() };
    }
    if (command.queueVersion !== adapters.getQueueVersion()) {
      return reject('STALE_QUEUE');
    }
    const removed = adapters.removeQueueItem(command.queueId);
    if (!removed) return reject('NOT_FOUND');
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  if (command.action === 'move') {
    if (command.queueVersion !== adapters.getQueueVersion()) {
      return reject('STALE_QUEUE');
    }
    const moved = adapters.moveQueueItem(command.queueId, command.to);
    if (!moved) return reject('NOT_FOUND');
    return { status: 'ok', queueVersion: adapters.getQueueVersion() };
  }

  return reject('UNSUPPORTED');
}
