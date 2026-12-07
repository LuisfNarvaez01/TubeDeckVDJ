/** Keeps keyboard focus inside an open drawer and returns it to its launcher on close. */
export function activateDialogFocus(dialog: HTMLElement, onClose: () => void): () => void {
  const previous = document.activeElement as HTMLElement | null;
  const focusable = (): HTMLElement[] => Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'
  )).filter((el) => !el.hidden && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0);
  dialog.tabIndex = -1;
  (focusable()[0] ?? dialog).focus();
  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Tab') {
      const controls = focusable();
      const index = controls.indexOf(document.activeElement as HTMLElement);
      if (controls.length === 0 || index < 0 || (!event.shiftKey && index === controls.length - 1) || (event.shiftKey && index === 0)) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) ?? dialog : controls[0] ?? dialog).focus();
      }
    }
  };
  document.addEventListener('keydown', onKey);
  return () => {
    document.removeEventListener('keydown', onKey);
    if (previous?.isConnected) previous.focus();
  };
}
