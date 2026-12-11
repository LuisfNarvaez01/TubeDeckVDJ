import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagesCenter } from '../../../src/renderer/components/MessagesCenter';
import { BoothCard } from '../../../src/renderer/components/SettingsAccount';
import { tableLabel, useSongRequestStore } from '../../../src/renderer/store/useSongRequestStore';
import type { ChatMessage, SongRequestsSnapshot } from '../../../src/shared/types';

const INITIAL_SNAPSHOT = useSongRequestStore.getState().snapshot;

function makeLinkedSnapshot(chat: ChatMessage[] = []): SongRequestsSnapshot {
  const base = structuredClone(INITIAL_SNAPSHOT);
  return {
    ...base,
    mode: 'cloud',
    cloud: {
      ...base.cloud,
      registered: true,
      venueId: 'ab12cd34',
      business: { name: 'Nativos Bar', slug: 'nativos' },
      connection: 'online'
    },
    chat
  };
}

describe('MessagesCenter', () => {
  beforeEach(() => {
    localStorage.clear();
    useSongRequestStore.setState({ snapshot: makeLinkedSnapshot() });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { tubedeckAPI?: unknown }).tubedeckAPI;
  });

  it('clears the active chat immediately when clicking Limpiar', async () => {
    const chat: ChatMessage[] = [
      { id: 'm1', from: 'pos', author: 'Caja', text: 'Cumpleaños mesa 5', at: '2026-12-07T22:00:00.000Z' },
      { id: 'm2', from: 'dj', author: 'DJ', text: 'Listo', at: '2026-12-07T22:01:00.000Z' }
    ];
    useSongRequestStore.setState({ snapshot: makeLinkedSnapshot(chat) });

    const clearedSnapshot = makeLinkedSnapshot([]);
    const clearRequestChat = vi.fn().mockResolvedValue({ success: true, data: clearedSnapshot });
    (window as unknown as { tubedeckAPI: Record<string, unknown> }).tubedeckAPI = {
      clearRequestChat
    };

    render(<MessagesCenter />);

    fireEvent.click(screen.getByRole('button', { name: /Mensajes de la caja/i }));
    expect(screen.getByText('Cumpleaños mesa 5')).toBeTruthy();
    expect(screen.getByText('Listo', { selector: 'p' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));

    await waitFor(() => expect(clearRequestChat).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Cumpleaños mesa 5')).toBeNull());
    expect(screen.getByText(/Aún no hay mensajes/i)).toBeTruthy();
  });

  it('opens Historial, lists past days, switches selected date, and returns to live chat', async () => {
    const liveChat: ChatMessage[] = [
      { id: 'm-live', from: 'pos', author: 'Caja', text: 'Mensaje del turno actual', at: '2026-12-07T23:00:00.000Z' }
    ];
    useSongRequestStore.setState({ snapshot: makeLinkedSnapshot(liveChat) });

    const listChatHistoryDays = vi.fn().mockResolvedValue({
      success: true,
      data: [
        { day: '2026-12-06', count: 2 },
        { day: '2026-12-05', count: 1 }
      ]
    });
    const getChatHistoryDay = vi.fn().mockImplementation(async (day: string) => {
      if (day === '2026-12-06') {
        return {
          success: true,
          data: [
            { id: 'h1', from: 'pos', author: 'Caja', text: 'Sube volumen terraza', at: '2026-12-06T21:10:00.000Z' },
            { id: 'h2', from: 'dj', author: 'DJ', text: 'Subido', at: '2026-12-06T21:11:00.000Z' }
          ]
        };
      }
      return {
        success: true,
        data: [{ id: 'h3', from: 'pos', author: 'Caja', text: 'Mesa 2 pide vallenato', at: '2026-12-05T20:30:00.000Z' }]
      };
    });

    (window as unknown as { tubedeckAPI: Record<string, unknown> }).tubedeckAPI = {
      listChatHistoryDays,
      getChatHistoryDay
    };

    render(<MessagesCenter />);

    fireEvent.click(screen.getByRole('button', { name: /Mensajes de la caja/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Historial' }));

    await waitFor(() => expect(listChatHistoryDays).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getChatHistoryDay).toHaveBeenCalledWith('2026-12-06', undefined));

    expect(screen.getByText('Sube volumen terraza')).toBeTruthy();
    expect(screen.getByText('Subido')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Mensaje para la caja')).toBeNull();

    const daySelect = screen.getByLabelText('Fecha del historial') as HTMLSelectElement;
    fireEvent.change(daySelect, { target: { value: '2026-12-05' } });

    await waitFor(() => expect(getChatHistoryDay).toHaveBeenCalledWith('2026-12-05', undefined));
    await waitFor(() => expect(screen.getByText('Mesa 2 pide vallenato')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Volver al chat' }));
    expect(screen.getByText('Mensaje del turno actual')).toBeTruthy();
    expect(screen.getByPlaceholderText('Mensaje para la caja')).toBeTruthy();
  });
  it('loads additional messages without replacing the first page', async () => {
    const first = Array.from({ length: 200 }, (_, i): ChatMessage => ({ id: String(i), from: 'pos', author: 'Caja', text: `Texto ${i}`, at: '2026-12-06T20:00:00Z' }));
    const getChatHistoryDay = vi.fn().mockResolvedValueOnce({ success: true, data: first })
      .mockResolvedValueOnce({ success: true, data: [{ ...first[0], id: 'last', text: 'Ultimo' }] });
    (window as unknown as { tubedeckAPI: Record<string, unknown> }).tubedeckAPI = {
      listChatHistoryDays: vi.fn().mockResolvedValue({ success: true, data: [{ day: '2026-12-06', count: 201 }] }), getChatHistoryDay
    };
    render(<MessagesCenter />);
    fireEvent.click(screen.getByRole('button', { name: /Mensajes de la caja/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
    const more = await screen.findByRole('button', { name: /Cargar m.s mensajes/ });
    fireEvent.click(more);
    expect(await screen.findByText('Ultimo')).toBeTruthy();
    expect(screen.getByText('Texto 0')).toBeTruthy();
    expect(getChatHistoryDay).toHaveBeenLastCalledWith('2026-12-06', 200);
    expect(screen.queryByRole('button', { name: /Cargar m.s mensajes/ })).toBeNull();
  });

  it('asks for confirmation before Borrar chat, invokes resetRequestChat once, and toggles DJ lock in BoothCard', async () => {
    const chat: ChatMessage[] = [
      { id: 'm1', from: 'pos', author: 'Caja', text: 'Hola cabina', at: '2026-12-10T22:00:00.000Z' }
    ];
    useSongRequestStore.setState({ snapshot: makeLinkedSnapshot(chat) });

    const resetRequestChat = vi.fn().mockResolvedValue({ success: true, data: makeLinkedSnapshot([]) });
    const setRemoteLock = vi.fn().mockResolvedValue({
      success: true,
      data: { ...makeLinkedSnapshot([]), desk: { ...makeLinkedSnapshot([]).desk, remoteLock: true } }
    });
    (window as unknown as { tubedeckAPI: Record<string, unknown> }).tubedeckAPI = {
      resetRequestChat,
      setRemoteLock
    };

    render(<MessagesCenter />);
    fireEvent.click(screen.getByRole('button', { name: /Mensajes de la caja/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar chat' }));
    expect(screen.getByText('¿Borrar el chat activo? También se limpia en la caja; el historial por fecha se conserva.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(resetRequestChat).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Hola cabina')).toBeNull());

    cleanup();
    render(<BoothCard />);
    fireEvent.click(screen.getByLabelText(/Bloquear control remoto desde la caja/i));
    await waitFor(() => expect(setRemoteLock).toHaveBeenCalledWith(true));
    expect(tableLabel('Caja')).toBe('Caja');
  });

});
