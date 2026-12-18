'use client';
import { useId, useRef, useState } from 'react';
import type { Person } from '@/lib/types';
import { cx, inputClass } from './ui';

/**
 * Dropdown of people with a search box: click to open the whole list, type a few letters to
 * filter (by name or by the grey detail, e.g. "สตาฟ"), then click a name or use ↑ ↓ Enter.
 */
export default function PersonPicker({
  people,
  value,
  onChange,
  placeholder = 'เลือกชื่อ',
  detail,
  className,
}: {
  people: Person[];
  /** The chosen name, "" = nobody yet. */
  value: string;
  onChange: (name: string) => void;
  placeholder?: string;
  /** Grey text after each name, e.g. the role. Also searched. */
  detail?: (person: Person) => string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const q = query.trim();
  const matches = q ? people.filter((p) => p.name.includes(q) || (detail?.(p) ?? '').includes(q)) : people;

  function choose(person: Person) {
    onChange(person.name);
    setQuery('');
    setOpen(false);
  }

  function moveActive(step: number) {
    const next = Math.max(0, Math.min(matches.length - 1, active + step));
    setActive(next);
    setOpen(true);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <div className={cx('relative', className ?? 'w-56')}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        className={cx(inputClass, 'w-full cursor-pointer pr-8', !open && value && 'font-medium')}
        value={open ? query : value}
        placeholder={open && value ? value : placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery('');
          setActive(0);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            moveActive(e.key === 'ArrowDown' ? 1 : -1);
          } else if (e.key === 'Enter' && open && matches[active]) {
            e.preventDefault();
            choose(matches[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-ink-soft" aria-hidden>
        ▾
      </span>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full min-w-60 overflow-auto rounded-lg border border-line bg-white py-1 shadow-lg"
        >
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-ink-soft">ไม่พบชื่อ</li>}
          {matches.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the input does not lose focus and close the list first
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx(
                'flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5 text-sm',
                i === active && 'bg-accent-soft',
                p.name === value && 'font-medium text-accent-strong',
              )}
            >
              <span className="truncate">{p.name}</span>
              {detail && <span className="shrink-0 text-xs text-ink-soft">{detail(p)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
