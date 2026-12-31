import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Archive, ArrowUpRight, Ellipsis, Pencil } from 'lucide-react';
import { label, type WorkRecord } from './api';

export type ProjectMenuTarget = { row: WorkRecord; anchor: HTMLButtonElement; point?: { x: number; y: number } };

export function ProjectOptionsButton({ row, expanded, open }: {
  row: WorkRecord; expanded: boolean; open: (target: ProjectMenuTarget) => void;
}) {
  return <button type="button" className="button project-options-trigger" aria-label={'Options for ' + label(row)}
    aria-haspopup="menu" aria-expanded={expanded} onClick={event => open({ row,anchor:event.currentTarget })}>
    <Ellipsis size={19} />
  </button>;
}

export function ProjectActions({ target, close, open, edit, archive }: {
  target: ProjectMenuTarget; close: () => void; open: () => void; edit: () => void; archive: () => void;
}) {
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
    <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(open)}><ArrowUpRight size={16} />Open project</button>
    <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(edit)}><Pencil size={16} />Edit project</button>
    {target.row.status !== 'Archived' && <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(archive)}><Archive size={16} />Archive project</button>}
  </div>;
}
