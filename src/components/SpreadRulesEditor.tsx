'use client';
import { distinctValues } from '@/lib/defaults';
import { spreadValue } from '@/lib/problem';
import { IMPORTANCE_LABELS, type Importance, type Person, type Settings, type SpreadRule } from '@/lib/types';
import { NumberInput, Segmented } from './ui';

export const IMPORTANCE_OPTIONS = ([0, 1, 2, 3] as Importance[]).map((v) => ({ value: v, label: IMPORTANCE_LABELS[v] }));

/** One row per column: how important it is to mix it, and an optional hard limit. */
export default function SpreadRulesEditor({
  people,
  settings,
  rules,
  unit,
  onChange,
}: {
  people: Person[];
  settings: Settings;
  rules: SpreadRule[];
  /** "วง" or "กลุ่ม" */
  unit: string;
  onChange: (rules: SpreadRule[]) => void;
}) {
  const setRule = (column: string, patch: Partial<SpreadRule>) =>
    onChange(rules.map((r) => (r.column === column ? { ...r, ...patch } : r)));

  return (
    <div className="divide-y divide-line">
      {rules.map((rule) => {
        const values = distinctValues(people, rule.column, (p) => spreadValue(p, rule.column, settings));
        return (
          <div key={rule.column} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
            <div className="min-w-[180px] flex-1">
              <div className="font-medium">{rule.column}</div>
              <div className="truncate text-xs text-ink-soft">
                {values.length === 0
                  ? 'ว่างทั้งคอลัมน์'
                  : `${values.length} ค่า: ${values.slice(0, 5).join(', ')}${values.length > 5 ? ', …' : ''}`}
              </div>
            </div>
            <Segmented<Importance>
              size="sm"
              value={rule.importance}
              onChange={(importance) => setRule(rule.column, { importance })}
              options={IMPORTANCE_OPTIONS}
            />
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              ค่าเดียวกันไม่เกิน
              <NumberInput
                className="h-8 w-16"
                value={rule.maxSame}
                allowEmpty
                min={1}
                placeholder="—"
                onChange={(maxSame) => setRule(rule.column, { maxSame })}
              />
              คน/{unit}
            </label>
          </div>
        );
      })}
    </div>
  );
}
