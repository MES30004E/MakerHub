import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { label, type WorkRecord } from './api';

export type MenuTarget = { row: WorkRecord; anchor: HTMLButtonElement; point?: { x: number; y: number } };

export function OptionsButton({ row, expanded, open }: {
  row: WorkRecord; expanded: boolean; open: (target: MenuTarget) => void;
}) {
  return <button type="button" className="button project-options-trigger" aria-label={'Options for ' + label(row)}
    aria-haspopup="menu" aria-expanded={expanded} onClick={event => open({ row,anchor:event.currentTarget })}>
    <Ellipsis size={19} />
  </button>;
}

export type MenuItem = { name: string; icon: ReactNode; run: () => void; danger?: boolean };

/** The menu a right-click or an options button opens. It works by mouse, touch and keyboard. */
export function RecordMenu({ target, items, note, close }: { target: MenuTarget; items: MenuItem[]; note?: string; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.showPopover();
    const { width,height } = menu.getBoundingClientRect();
    const anchor = target.anchor.getBoundingClientRect();
    const x = target.point?.x ?? anchor.right - width;
    const y = target.point?.y ?? anchor.bottom + 4;
    menu.style.left = Math.max(8,Math.min(x,window.innerWidth - width - 8)) + 'px';
    menu.style.top = Math.max(8,Math.min(y,window.innerHeight - height - 8)) + 'px';
    menu.querySelector('button')?.focus();
  },[target]);

  function choose(action: () => void) {
    target.anchor.focus();
    close();
    action();
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      choose(() => {});
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step && !['Home','End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return <div ref={ref} popover="auto" className="action-list project-actions" role="menu"
    aria-label={'Options for ' + label(target.row)} onKeyDown={onKeyDown}
    onToggle={event => { if (event.newState === 'closed') close(); }}>
    {items.map(({ name,icon,run,danger }) => <button key={name} role="menuitem" type="button" tabIndex={-1} className={danger ? 'is-danger' : undefined} onClick={() => choose(run)}>{icon}{name}</button>)}
    {note && <p>{note}</p>}
  </div>;
}
