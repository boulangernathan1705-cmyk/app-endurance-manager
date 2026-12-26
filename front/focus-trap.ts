// Keyboard focus trap and opener restoration for in-page modals and dialogs.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export interface FocusTrapOptions {
  returnFocus?: Element | null;
}

function visibleFocusable(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element => {
    if (element.closest('[hidden],[inert]')) return false;
    return element.getClientRects().length > 0;
  });
}

export function trapFocus(container: HTMLElement, options: FocusTrapOptions = {}): () => void {
  const previous = options.returnFocus ?? (typeof document !== 'undefined' ? document.activeElement : null);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const items = visibleFocusable(container);
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0],
      last = items[items.length - 1],
      active = document.activeElement;
    if (event.shiftKey) {
      if (!active || active === first || !container.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !container.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', onKeyDown);
  return () => {
    container.removeEventListener('keydown', onKeyDown);
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus({preventScroll: true});
    }
  };
}
