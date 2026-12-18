'use client';
import { useMemo, useState } from 'react';
import { swapInGroups } from '@/lib/check';
import { evaluateGroups, planCost, type GroupProblem, type GroupReport } from '@/lib/groups';
import { CAMP_NAME } from '@/lib/config';
import type { GroupPlan, GroupSettings, Person, Settings } from '@/lib/types';
import { Badge, Card, afterDragStart, cx, inputClass } from './ui';

type Selected = { group: number; person: number } | null;

const moved = (plan: GroupPlan, person: number, to: number): GroupPlan =>
  plan.map((ids, g) => (g === to ? [...ids, person] : ids.filter((p) => p !== person)));

/** The groups as cards, with click/drag to swap, and a table to compare them. */
export default function GroupResult({
  people,
  settings,
  group,
  problem,
  plan,
  onPlanChange,
  onLocksChange,
}: {
  people: Person[];
  settings: Settings;
  group: GroupSettings;
  problem: GroupProblem;
  plan: GroupPlan;
  onPlanChange: (plan: GroupPlan) => void;
  onLocksChange: (locks: Record<string, number>) => void;
}) {
  const [selected, setSelected] = useState<Selected>(null);
  const [showDetails, setShowDetails] = useState(true);
  const [search, setSearch] = useState('');
  const report = useMemo(() => evaluateGroups(problem, plan), [problem, plan]);
  // The plan can change under a selection (undo, new run): ignore a selection that no longer fits.
  const sel = selected && plan[selected.group]?.includes(selected.person) ? selected : null;
  const query = search.trim();

  /** For the selected person: is swapping with each other person better or worse? */
  const outcomes = useMemo(() => {
    const map = new Map<number, 'better' | 'worse' | 'same'>();
    if (!sel) return map;
    const now = planCost(problem, plan);
    plan.forEach((ids, g) => {
      if (g === sel.group) return;
      for (const id of ids) {
        const next = swapInGroups(plan, [sel.person, id]);
        const hard = evaluateGroups(problem, next).hardCount;
        const cost = planCost(problem, next);
        map.set(id, hard > report.hardCount ? 'worse' : cost < now - 1e-6 ? 'better' : 'same');
      }
    });
    return map;
  }, [sel, plan, problem, report]);

  const isStaff = (id: number) => settings.staffRoles.includes(people[id].attrs[settings.roleColumn] ?? '');

  /** e.g. "ทำอาหาร เก่ง · งานช่าง พอได้ · หญิง · วิศวะ" */
  function details(person: Person): string {
    const skills = problem.skills.map((s) => {
      const word = person.attrs[s.column];
      return word && `${s.column.replace(/^ทักษะ(การ)?\s*/, '')} ${word}`;
    });
    const others = problem.rules.filter((r) => r.column !== settings.roleColumn).map((r) => person.attrs[r.column]);
    return [...skills, ...others].filter(Boolean).join(' · ');
  }

  function clickPerson(g: number, person: number) {
    if (!sel || sel.group === g) return setSelected(sel?.person === person ? null : { group: g, person });
    onPlanChange(swapInGroups(plan, [sel.person, person]));
    setSelected(null);
  }

  function moveHere(g: number) {
    if (!sel || sel.group === g || plan[sel.group].length <= 1) return;
    onPlanChange(moved(plan, sel.person, g));
    setSelected(null);
  }

  function toggleLock(name: string, g: number) {
    const next = { ...group.locks };
    if (next[name] === g) delete next[name];
    else next[name] = g;
    onLocksChange(next);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {report.hardCount === 0 ? (
          <Badge tone="ok">✓ ผ่านกฎสำคัญครบ</Badge>
        ) : (
          <Badge tone="hard">ผิดกฎสำคัญ {report.hardCount} จุด</Badge>
        )}
        {report.softCount > 0 && <Badge tone="soft">ควรปรับ {report.softCount} จุด</Badge>}
        <Badge>
          {plan.length} กลุ่ม · {problem.members.length} คน
        </Badge>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <input
            className={cx(inputClass, 'h-9 w-48')}
            placeholder="ค้นหาชื่อ…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" className="h-4 w-4 accent-accent" checked={showDetails} onChange={(e) => setShowDetails(e.target.checked)} />
            แสดงรายละเอียด
          </label>
        </div>
      </div>

      <CompareTable problem={problem} group={group} report={report} />

      <p className="text-sm text-ink-soft print:hidden">
        {sel ? (
          <>
            เลือก <b className="text-ink">{people[sel.person].name}</b> แล้ว — คลิกคนในกลุ่มอื่นเพื่อสลับ (
            <span className="text-ok">เขียว = สมดุลขึ้น</span>, <span className="text-hard">แดง = ผิดกฎ</span>) หรือกด
            &quot;ย้ายมากลุ่มนี้&quot; · คลิกชื่อเดิมเพื่อยกเลิก
          </>
        ) : (
          <>คลิกชื่อแล้วคลิกอีกคนในกลุ่มอื่นเพื่อสลับ หรือลากไปวางทับ · กดกุญแจเพื่อล็อกคนไว้กลุ่มเดิมตอนจัดใหม่</>
        )}
      </p>

      <h2 className="hidden text-xl font-semibold print:block">{CAMP_NAME} — รายชื่อกลุ่ม</h2>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4 print:grid-cols-3">
        {plan.map((ids, g) => {
          const list = report.issues[g];
          return (
            <section
              key={g}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.target === e.currentTarget) moveHere(g);
              }}
              className={cx(
                'flex flex-col rounded-2xl border bg-white p-3 break-inside-avoid',
                list.some((i) => i.level === 'hard') ? 'border-hard/60 ring-1 ring-hard/20' : 'border-line',
              )}
            >
              <header className="mb-2 flex items-center justify-between gap-2 px-1">
                <div className="font-semibold">{group.groupNames[g]}</div>
                <div className="text-xs text-ink-soft">{ids.length} คน</div>
              </header>
              <ul className="space-y-1">
                {[...ids].sort((a, b) => Number(isStaff(b)) - Number(isStaff(a)) || a - b).map((id) => {
                  const person = people[id];
                  const isSel = sel?.person === id;
                  const outcome = outcomes.get(id);
                  const match = query !== '' && person.name.includes(query);
                  const locked = group.locks[person.name] === g;
                  return (
                    <li
                      key={id}
                      draggable
                      onDragStart={() => afterDragStart(() => setSelected({ group: g, person: id }))}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (sel && sel.group !== g) clickPerson(g, id);
                      }}
                      onClick={() => clickPerson(g, id)}
                      className={cx(
                        'group flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-sm transition-colors select-none',
                        isSel
                          ? 'border-accent bg-accent text-white'
                          : outcome === 'better'
                            ? 'border-ok/50 bg-ok-soft'
                            : outcome === 'worse'
                              ? 'border-hard/30 bg-hard-soft/60 text-ink-soft'
                              : 'border-transparent hover:border-line hover:bg-paper',
                        query !== '' && !match && !isSel && 'opacity-35',
                        match && 'ring-2 ring-accent',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate">{person.name}</span>
                          {isStaff(id) && (
                            <span
                              className={cx(
                                'rounded px-1 text-[10px] font-medium whitespace-nowrap',
                                isSel ? 'bg-white/20 text-white' : 'bg-accent-soft text-accent-strong',
                              )}
                            >
                              {person.attrs[settings.roleColumn]}
                            </span>
                          )}
                        </div>
                        {showDetails && (
                          <div className={cx('mt-0.5 text-xs', isSel ? 'text-white/80' : 'text-ink-soft')}>
                            {details(person)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        title={locked ? 'ล็อกไว้กลุ่มนี้ (กดเพื่อปลด)' : 'ล็อกไว้กลุ่มนี้'}
                        aria-label={locked ? `ปลดล็อก ${person.name}` : `ล็อก ${person.name}`}
                        aria-pressed={locked}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLock(person.name, g);
                        }}
                        className={cx(
                          'shrink-0 text-sm leading-5 print:hidden',
                          !locked && 'opacity-0 group-hover:opacity-50 focus-visible:opacity-100',
                        )}
                      >
                        {locked ? '🔒' : '🔓'}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {sel && sel.group !== g && plan[sel.group].length > 1 && (
                <button
                  type="button"
                  onClick={() => moveHere(g)}
                  className="mt-2 rounded-lg border border-dashed border-line-strong py-1.5 text-xs text-ink-soft hover:border-accent hover:text-accent print:hidden"
                >
                  + ย้าย {people[sel.person].name} มากลุ่มนี้
                </button>
              )}
              {list.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-line pt-2 text-xs print:hidden">
                  {list.map((i) => (
                    <li key={i.message} className={i.level === 'hard' ? 'text-hard' : 'text-soft'}>
                      {i.level === 'hard' ? '●' : '○'} {i.message}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** One row per group, so it is easy to see whether the groups are balanced. */
function CompareTable({ problem, group, report }: { problem: GroupProblem; group: GroupSettings; report: GroupReport }) {
  // Columns with many values (e.g. 15 schools) would not fit: those show only in the cards.
  const rules = problem.rules.filter((r) => r.values.length <= 8);
  return (
    <Card title="เทียบแต่ละกลุ่ม" className="print:hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-line text-left align-bottom text-ink-soft">
              <th className="py-2 pr-4 font-medium">กลุ่ม</th>
              <th className="px-3 py-2 font-medium">คน</th>
              {problem.skills.map((s) => (
                <th key={s.column} className="px-3 py-2 font-medium">
                  {s.column}
                  <span className="block text-xs font-normal">คะแนนรวม (คนระดับ {s.requireLevel ?? s.maxLevel}+)</span>
                </th>
              ))}
              {rules.map((r) => (
                <th key={r.column} className="px-3 py-2 font-medium">
                  {r.column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.stats.map((stat, g) => (
              <tr key={g} className="border-b border-line/60 last:border-0">
                <td className="py-2 pr-4 font-medium whitespace-nowrap">{group.groupNames[g]}</td>
                <td className="px-3 py-2">{stat.size}</td>
                {problem.skills.map((s) => {
                  const { total, skilled } = stat.skills[s.column];
                  return (
                    <td key={s.column} className={cx('px-3 py-2', s.requireLevel !== null && skilled === 0 && 'text-hard')}>
                      {total} <span className="text-ink-soft">({skilled} คน)</span>
                    </td>
                  );
                })}
                {rules.map((r) => (
                  <td key={r.column} className="px-3 py-2">
                    {r.values.map((v, i) => (
                      <span key={v} className="whitespace-nowrap">
                        {i > 0 && <span className="text-line-strong"> · </span>}
                        <span className="text-ink-soft">{v}</span> {stat.counts[r.column][v]}
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
