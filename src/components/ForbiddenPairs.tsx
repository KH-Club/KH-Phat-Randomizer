'use client';
import { useState } from 'react';
import type { Person } from '@/lib/types';
import PersonPicker from './PersonPicker';
import { Button, Card, cx } from './ui';

/** One shared list, used for both the groups and the night circles. */
export default function ForbiddenPairs({
  people,
  pairs,
  detail,
  onChange,
}: {
  people: Person[];
  pairs: [string, string][];
  /** Grey text next to each name in the dropdown, e.g. the role. */
  detail?: (person: Person) => string;
  onChange: (pairs: [string, string][]) => void;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const names = new Set(people.map((p) => p.name));
  const valid = names.has(a) && names.has(b) && a !== b;
  const exists = pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

  function add() {
    if (!valid || exists) return;
    onChange([...pairs, [a, b]]);
    setA('');
    setB('');
  }

  return (
    <Card
      title="คู่ต้องห้าม"
      description="คู่ที่ไม่ควรอยู่ด้วยกัน เช่น แฟน พี่น้อง เพื่อนสนิทมาก (กฎเหล็ก) ใช้รายการเดียวกันทั้งตอนจัดกลุ่มและจัดวงกลางคืน"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="mb-1.5 block text-sm font-medium">คนที่ 1</span>
          <PersonPicker people={people} value={a} onChange={setA} detail={detail} />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium">คนที่ 2</span>
          <PersonPicker people={people.filter((p) => p.name !== a)} value={b} onChange={setB} detail={detail} />
        </div>
        <Button onClick={add} disabled={!valid || exists}>
          เพิ่มคู่
        </Button>
        {exists && <span className="text-sm text-ink-soft">มีคู่นี้แล้ว</span>}
      </div>
      {pairs.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {pairs.map(([x, y], i) => (
            <li
              key={`${x}|${y}|${i}`}
              className={cx(
                'flex items-center gap-2 rounded-full border px-3 py-1 text-sm',
                names.has(x) && names.has(y) ? 'border-line bg-paper' : 'border-soft/40 bg-soft-soft text-soft',
              )}
            >
              {x} ✕ {y}
              <button
                type="button"
                className="text-ink-soft hover:text-hard"
                aria-label={`ลบคู่ ${x} กับ ${y}`}
                onClick={() => onChange(pairs.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
