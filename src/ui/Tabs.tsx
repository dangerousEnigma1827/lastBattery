import { useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './art';

export interface TabDef<K extends string> { readonly key: K; readonly label: ReactNode; readonly icon?: IconName; readonly badge?: ReactNode }

export const tabId = (base: string, key: string) => `${base}-tab-${key}`;
export const panelId = (base: string, key: string) => `${base}-panel-${key}`;

/**
 * An ARIA tab strip: one tab stop, arrow keys / Home / End move between tabs and select them.
 * Panels are rendered by the caller with `role="tabpanel"`, `id={panelId(...)}` and `aria-labelledby={tabId(...)}`.
 */
export function Tabs<K extends string>({ tabs, value, onChange, label, idBase, className }: {
  tabs: readonly TabDef<K>[]; value: K; onChange(k: K): void; label: string; idBase: string; className?: string;
}) {
  const refs = useRef(new Map<K, HTMLButtonElement>());
  const go = (i: number) => {
    const t = tabs[(i + tabs.length) % tabs.length]!;
    onChange(t.key);
    refs.current.get(t.key)?.focus();
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault(); e.stopPropagation();
    go(to);
  };
  return (
    <div className={`tabs ${className ?? ''}`} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          ref={(el) => { if (el) refs.current.set(t.key, el); else refs.current.delete(t.key); }}
          id={tabId(idBase, t.key)}
          className={`tab${t.key === value ? ' on' : ''}`}
          role="tab"
          type="button"
          aria-selected={t.key === value}
          aria-controls={panelId(idBase, t.key)}
          tabIndex={t.key === value ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.icon && <Icon name={t.icon} />}<span className="tab-label">{t.label}</span>{t.badge !== undefined && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}
