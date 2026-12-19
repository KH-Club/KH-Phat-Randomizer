'use client';
import { useMemo } from 'react';
import { CAMP_NAME } from '@/lib/config';
import { cellKey, currentTable, evaluateRotation, rotationWarnings } from '@/lib/rotation';
import type { RotationPlan, RotationSettings } from '@/lib/types';
import RotationSettingsView from './RotationSettingsView';
import { Badge, Button, Card, Warnings, cx } from './ui';

/** Background per project, so the same project is easy to follow across the table. */
const TINTS = ['#e0e7ff', '#dcfce7', '#ffedd5', '#fce7f3', '#cffafe', '#fef9c3', '#ede9fe', '#fee2e2', '#e7e5e4', '#d1fae5'];

/** Which project each group visits on each day. */
export default function RotationStep({
  groupNames,
  rotation,
  plan,
  canUndo,
  onChange,
  onPlanChange,
  onUndo,
  onGenerate,
  onExport,
  onNext,
}: {
  groupNames: string[];
  rotation: RotationSettings;
  plan: RotationPlan | null;
  canUndo: boolean;
  onChange: (rotation: RotationSettings) => void;
  onPlanChange: (plan: RotationPlan, locks: Record<string, string>) => void;
  onUndo: () => void;
  onGenerate: () => void;
  onExport: () => void;
  onNext: () => void;
}) {
  const G = groupNames.length;
  const { projects, days } = rotation;
  const table = useMemo(() => currentTable(rotation, G, plan), [rotation, G, plan]);
  const report = useMemo(() => evaluateRotation(rotation, groupNames, table), [rotation, groupNames, table]);
  const started = report.empty < days * G;
  const tint = (id: string | null) => {
    const i = projects.findIndex((p) => p.id === id);
    return i < 0 ? undefined : TINTS[i % TINTS.length];
  };

  /** A project picked by hand is locked, so "จัดตารางใหม่" keeps it. Clearing the cell unlocks it. */
  function pick(d: number, g: number, id: string) {
    const locks = { ...rotation.locks };
    if (id) locks[cellKey(d, g)] = id;
    else delete locks[cellKey(d, g)];
    onPlanChange(
      table.map((row, i) => row.map((x, j) => (i === d && j === g ? id || null : x))),
      locks,
    );
  }

  function toggleLock(d: number, g: number) {
    const key = cellKey(d, g);
    const locks = { ...rotation.locks };
    const id = table[d][g];
    if (locks[key]) delete locks[key];
    else if (id) locks[key] = id;
    onPlanChange(table, locks);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">ตารางเวียนโครง</h1>
          <p className="mt-1 text-sm text-ink-soft">
            แต่ละกลุ่มไปวันละ 1 โครง โครงเดียวรับหลายกลุ่มได้ ค่ายที่ไม่มีการเวียนข้ามขั้นนี้ได้
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onUndo} disabled={!canUndo}>
            ↶ ย้อนกลับ
          </Button>
          <Button onClick={() => window.print()} disabled={!started}>
            พิมพ์
          </Button>
          <Button onClick={onExport} disabled={!started}>
            ดาวน์โหลด Excel
          </Button>
          <Button variant="primary" onClick={onGenerate} disabled={projects.length === 0}>
            {started ? 'จัดตารางใหม่' : 'จัดตาราง'}
          </Button>
          <Button variant="ghost" onClick={onNext}>
            วงคุยกลางคืน →
          </Button>
        </div>
      </div>

      <Warnings items={rotationWarnings(rotation, G)} />

      <RotationSettingsView rotation={rotation} groups={G} onChange={onChange} />

      <h2 className="hidden text-xl font-semibold print:block">{CAMP_NAME} — ตารางเวียนโครง</h2>

      <Card
        title="ตาราง"
        description={
          <span className="print:hidden">
            เลือกโครงเองในช่องไหน ช่องนั้นจะถูกล็อก 🔒 ตอนกดจัดตารางจะไม่เปลี่ยน กดกุญแจเพื่อปลด
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {started && report.empty > 0 && <Badge>ว่าง {report.empty} ช่อง</Badge>}
            {started && report.hardCount > 0 && <Badge tone="hard">ผิดกฎสำคัญ {report.hardCount} จุด</Badge>}
            {started && report.softCount > 0 && <Badge tone="soft">ควรปรับ {report.softCount} จุด</Badge>}
            {report.empty === 0 && report.hardCount === 0 && <Badge tone="ok">✓ ผ่านกฎสำคัญครบ</Badge>}
            {report.empty === 0 && G > 1 && report.unmet.length === 0 && <Badge tone="ok">✓ ทุกกลุ่มได้เจอกัน</Badge>}
            {Object.keys(rotation.locks).length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => onPlanChange(table, {})}>
                ปลดล็อกทั้งหมด
              </Button>
            )}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-sm">
            <thead>
              <tr className="text-left text-ink-soft">
                <th className="px-2 py-1 font-medium">วัน</th>
                {groupNames.map((name, g) => (
                  <th key={g} className="px-2 py-1 font-medium whitespace-nowrap">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.map((row, d) => (
                <tr key={d}>
                  <td className="px-2 font-medium whitespace-nowrap">วันที่ {d + 1}</td>
                  {row.map((id, g) => {
                    const level = started ? report.cells.get(cellKey(d, g)) : undefined;
                    const locked = !!rotation.locks[cellKey(d, g)];
                    return (
                      <td key={g} className="min-w-36 p-0">
                        <div
                          className={cx(
                            'flex items-center rounded-lg border',
                            level === 'hard' ? 'border-hard' : level === 'soft' ? 'border-soft' : 'border-line',
                          )}
                          style={{ background: tint(id) }}
                        >
                          <select
                            aria-label={`${groupNames[g]} วันที่ ${d + 1}`}
                            className="h-9 min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent pl-2.5 outline-accent"
                            value={id ?? ''}
                            onChange={(e) => pick(d, g, e.target.value)}
                          >
                            <option value="">—</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                                {p.closedDays.includes(d) ? ' (ปิด)' : ''}
                              </option>
                            ))}
                          </select>
                          {id && (
                            <button
                              type="button"
                              aria-pressed={locked}
                              aria-label={locked ? 'ปลดล็อกช่องนี้' : 'ล็อกช่องนี้'}
                              title={locked ? 'ล็อกไว้ (กดเพื่อปลด)' : 'ล็อกช่องนี้'}
                              className={cx('px-1.5 text-xs print:hidden', !locked && 'opacity-30 hover:opacity-100')}
                              onClick={() => toggleLock(d, g)}
                            >
                              {locked ? '🔒' : '🔓'}
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {started && report.issues.length > 0 && (
          <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm print:hidden">
            {report.issues.map((i) => (
              <li key={i.message} className={i.level === 'hard' ? 'text-hard' : 'text-soft'}>
                {i.level === 'hard' ? '●' : '○'} {i.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {started && (
        <Card title="แต่ละโครงรับกลุ่มไหนบ้าง">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-soft">
                  <th className="py-2 pr-4 font-medium">โครง</th>
                  {table.map((_, d) => (
                    <th key={d} className="px-3 py-2 font-medium whitespace-nowrap">
                      วันที่ {d + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} className="border-b border-line/60 align-top last:border-0">
                    <td className="py-2 pr-4 font-medium whitespace-nowrap">
                      <span className="mr-2 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: tint(p.id) }} />
                      {p.name}
                    </td>
                    {table.map((row, d) => {
                      const here = groupNames.filter((_, g) => row[g] === p.id);
                      return (
                        <td key={d} className="px-3 py-2">
                          {here.length > 0 ? (
                            here.join(', ')
                          ) : (
                            <span className="text-line-strong">{p.closedDays.includes(d) ? 'ปิด' : '—'}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {started && G > 1 && (
        <Card title="กลุ่มไหนเจอกันกี่วัน" description="นับวันที่สองกลุ่มอยู่โครงเดียวกัน ช่องสีเหลือง = ยังไม่เคยเจอกัน">
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-1 text-center text-sm">
              <thead>
                <tr className="text-ink-soft">
                  <td />
                  {groupNames.map((name, g) => (
                    <th key={g} className="px-2 py-1 font-medium whitespace-nowrap">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.meetings.map((row, a) => (
                  <tr key={a}>
                    <th className="px-2 text-left font-medium whitespace-nowrap">{groupNames[a]}</th>
                    {row.map((n, b) => (
                      <td
                        key={b}
                        className={cx(
                          'h-8 min-w-10 rounded-md',
                          a === b ? 'text-line-strong' : n === 0 ? 'bg-soft-soft font-medium text-soft' : 'bg-paper',
                        )}
                      >
                        {a === b ? '–' : n}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
