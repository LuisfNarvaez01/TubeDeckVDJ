import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GoogleReviewSettings } from '../../../src/renderer/components/GoogleReviewSettings';
import { useSongRequestStore } from '../../../src/renderer/store/useSongRequestStore';

const INITIAL_SNAPSHOT = useSongRequestStore.getState().snapshot;

describe('GoogleReviewSettings', () => {
  beforeEach(() => {
    useSongRequestStore.setState({ snapshot: structuredClone(INITIAL_SNAPSHOT) });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { tubedeckAPI?: unknown }).tubedeckAPI;
  });

  it('shows read-only mode when ecosystem googleReview comes from Lantify POS', () => {
    useSongRequestStore.setState({
      snapshot: {
        ...structuredClone(INITIAL_SNAPSHOT),
        cloud: {
          ...INITIAL_SNAPSHOT.cloud,
          registered: true,
          business: { name: 'Nativos', slug: 'nativos' },
          googleReview: {
            enabled: true,
            url: 'https://g.page/r/nativos/review',
            message: 'Califica a Nativos',
            source: 'ecosystem'
          }
        }
      }
    });

    render(<GoogleReviewSettings />);
    expect(screen.getByText(/Configurado desde tu negocio en Lantify POS/i)).toBeTruthy();
    expect(screen.getByText('https://g.page/r/nativos/review')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
  });

  it('validates HTTPS Google URLs, tests link, and saves local config via setGuestPageSettings', async () => {
    const setGuestPageSettings = vi.fn().mockResolvedValue({
      success: true,
      data: {
        ...structuredClone(INITIAL_SNAPSHOT),
        page: {
          ...INITIAL_SNAPSHOT.page,
          googleReview: {
            enabled: true,
            url: 'https://g.page/r/mi-bar/review',
            message: 'Déjanos 5 estrellas',
            source: 'local'
          }
        }
      }
    });
    const openGoogleReviewUrl = vi.fn().mockResolvedValue({ success: true, data: undefined });
    (window as unknown as { tubedeckAPI: Record<string, unknown> }).tubedeckAPI = {
      setGuestPageSettings,
      openGoogleReviewUrl
    };

    render(<GoogleReviewSettings />);

    fireEvent.click(screen.getByRole('switch', { name: 'Pedir reseña en Google al público' }));

    const urlInput = screen.getByLabelText(/Enlace de reseña en Google/i);
    fireEvent.change(urlInput, { target: { value: 'http://evil.com/review' } });
    expect(screen.getByRole('alert').textContent).toMatch(/HTTPS de Google/i);
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(urlInput, { target: { value: 'https://g.page/r/mi-bar/review' } });
    const msgInput = screen.getByLabelText(/Mensaje en el celular/i);
    fireEvent.change(msgInput, { target: { value: 'Déjanos 5 estrellas' } });

    fireEvent.click(screen.getByRole('button', { name: /Probar enlace/i }));
    await waitFor(() => expect(openGoogleReviewUrl).toHaveBeenCalledWith('https://g.page/r/mi-bar/review'));

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(setGuestPageSettings).toHaveBeenCalledWith({
        googleReview: {
          enabled: true,
          url: 'https://g.page/r/mi-bar/review',
          message: 'Déjanos 5 estrellas',
          source: 'local'
        }
      })
    );
    expect(screen.getByRole('status').textContent).toContain('Guardado');
  });
});
