import { useEffect, useRef } from 'react';

/**
 * Modal behaviour for a dialog element: focuses [data-autofocus] (or the first button) on open,
 * keeps Tab inside the dialog, and calls onEscape for the Escape key.
 */
export function useModal<T extends HTMLElement>(onEscape?: () => void) {
  const ref = useRef<T>(null);
  const escRef = useRef(onEscape);
  escRef.current = onEscape;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const focusables = () => [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input, [tabindex="0"]')];
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escRef.current) {
        e.preventDefault();
        e.stopPropagation();
        escRef.current();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement instanceof HTMLButtonElement) {
        // Game-style menus: up and down move between buttons (radios and inputs keep their own arrows).
        const buttons = [...el.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
        const i = buttons.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]!.focus();
      } else if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);

  return ref;
}
