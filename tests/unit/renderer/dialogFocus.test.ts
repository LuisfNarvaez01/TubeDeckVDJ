// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { activateDialogFocus } from '../../../src/renderer/controllers/dialogFocus';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

it('contains keyboard focus, closes on Escape and restores the launcher', () => {
  document.body.innerHTML = '<button id="launcher">Abrir</button><aside><button>Primero</button><button>Último</button></aside>';
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  const launcher = document.querySelector<HTMLButtonElement>('#launcher')!;
  const dialog = document.querySelector('aside')!;
  const controls = dialog.querySelectorAll('button');
  const close = vi.fn();
  launcher.focus();
  const cleanup = activateDialogFocus(dialog, close);
  expect(document.activeElement).toBe(controls[0]);
  controls[1].focus();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
  expect(document.activeElement).toBe(controls[0]);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true }));
  expect(document.activeElement).toBe(controls[1]);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  expect(close).toHaveBeenCalledOnce();
  cleanup();
  expect(document.activeElement).toBe(launcher);
});

it('leaves a handled Escape to the inner control', () => {
  const dialog = document.createElement('aside');
  document.body.append(dialog);
  const close = vi.fn();
  const cleanup = activateDialogFocus(dialog, close);
  const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  event.preventDefault();
  document.dispatchEvent(event);
  expect(close).not.toHaveBeenCalled();
  cleanup();
});
