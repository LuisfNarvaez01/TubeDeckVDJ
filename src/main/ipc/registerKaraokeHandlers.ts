import { ipcMain } from 'electron';
import { z } from 'zod';
import { IPC_CHANNELS } from '../../shared/ipcChannels';
import { KARAOKE_MAX_OFFSET_MS, type Result } from '../../shared/types';
import type { KaraokeModule } from '../services/karaoke/karaokeModule';

const FlagsPatch = z
  .object({
    lyrics: z.boolean(), singers: z.boolean(), scoring: z.boolean(), duel: z.boolean(), reactions: z.boolean(),
    pitch: z.boolean(), vocalRemove: z.boolean(), preferKaraoke: z.boolean(), recap: z.boolean()
  })
  .partial();
const Id = z.string().min(1).max(40);
const ActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('accept'), id: Id }),
  z.object({ type: z.literal('reject'), id: Id }),
  z.object({ type: z.literal('move'), id: Id, dir: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ type: z.literal('start'), id: Id }),
  z.object({ type: z.literal('finish'), id: Id, score: z.number().min(0).max(100).nullable() }),
  z.object({ type: z.literal('duel'), aId: Id, bId: Id }),
  z.object({ type: z.literal('close-night') }),
  z.object({ type: z.literal('clear-result') })
]);
const LyricsQuerySchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().max(300),
  artist: z.string().max(200),
  durationSec: z.number().min(0).max(36_000),
  forceRefresh: z.boolean().optional()
});
const LyricsOffsetSchema = z.number().finite().min(-KARAOKE_MAX_OFFSET_MS).max(KARAOKE_MAX_OFFSET_MS);

async function wrap<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { success: true, data: await fn() };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'No se pudo completar la acción' };
  }
}

export function registerKaraokeHandlers(mod: KaraokeModule): void {
  const { service, lyrics } = mod;
  ipcMain.handle(IPC_CHANNELS.KARAOKE_SNAPSHOT, () => wrap(() => service.snapshot()));
  ipcMain.handle(IPC_CHANNELS.KARAOKE_SET_FLAGS, (_e, raw: unknown) =>
    wrap(() => {
      service.setFlags(FlagsPatch.parse(raw));
      return service.snapshot();
    })
  );
  ipcMain.handle(IPC_CHANNELS.KARAOKE_ACTION, (_e, raw: unknown) =>
    wrap(() => {
      service.act(ActionSchema.parse(raw));
      return service.snapshot();
    })
  );
  ipcMain.handle(IPC_CHANNELS.KARAOKE_SET_MIC, (_e, raw: unknown) =>
    wrap(() => {
      const v = z.object({ deviceId: z.string().max(300).optional(), noMic: z.boolean().optional() }).parse(raw);
      if (v.deviceId !== undefined) service.setMicDevice(v.deviceId);
      if (v.noMic !== undefined) service.setNoMic(v.noMic);
      return service.snapshot();
    })
  );
  ipcMain.handle(IPC_CHANNELS.KARAOKE_LYRICS, (_e, raw: unknown) => wrap(() => lyrics.get(LyricsQuerySchema.parse(raw))));
  ipcMain.handle(IPC_CHANNELS.KARAOKE_LYRICS_OFFSET, (_e, rawId: unknown, rawMs: unknown) =>
    wrap(() => lyrics.setOffset(z.string().regex(/^[A-Za-z0-9_-]{11}$/).parse(rawId), LyricsOffsetSchema.parse(rawMs)))
  );
  // song on air (lets an accepted singer's turn start by itself)
  ipcMain.on(IPC_CHANNELS.KARAOKE_EVENT, (_e, raw: unknown) => {
    const id = z.string().regex(/^[A-Za-z0-9_-]{11}$/).nullable().safeParse(raw);
    if (id.success) service.noteOnAir(id.data);
  });
}
