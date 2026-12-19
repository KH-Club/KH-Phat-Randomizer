'use client';
import { useMemo, useState } from 'react';
import { CAMP_NAME } from '@/lib/config';
import { swapInCircles } from '@/lib/check';
import { recommendLeaders } from '@/lib/leaders';
import type { Problem } from '@/lib/problem';
import { campMeetings, evaluatePlan, projectMeetings } from '@/lib/scoring';
import type { CircleLock, Person, Plan, PlanReport, Settings } from '@/lib/types';
import { Badge, Button, afterDragStart, cx, inputClass } from './ui';

type Selected = { night: number; circle: number; person: number } | null;
type Outcome = 'better' | 'worse' | 'same';

/** Plan after moving one person into another circle on one night. */
function moved(problem: Problem, plan: Plan, night: number, person: number, to: number): Plan {
  const circles = plan.circles.map((day, d) =>
    d !== night ? day : day.map((c, g) => (g === to ? [...c, person] : c.filter((p) => p !== person))),
  );
  const draft = { circles, leaders: plan.leaders };
  return { circles, leaders: recommendLeaders(problem, draft, { nights: [night], keepValid: true }) };
}

export default function ResultStep({
  people,
  settings,
  problem,
  plan,
  report,
  canUndo,
  onChange,
  onLocksChange,
  onUndo,
  onRegenerate,
  onRerollNight,
  onExport,
  onEditSettings,
}: {
  people: Person[];
  settings: Settings;
  problem: Problem;
  plan: Plan;
  report: PlanReport;
  canUndo: boolean;
  onChange: (plan: Plan) => void;
  onLocksChange: (locks: CircleLock[]) => void;
  onUndo: () => void;
  onRegenerate: () => void;
  onRerollNight: (night: number) => void;
  onExport: () => void;
  onEditSettings: () => void;
}) {
  const [nightState, setNight] = useState(0);
  const night = Math.min(nightState, plan.circles.length - 1);
  const [selected, setSelected] = useState<Selected>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [search, setSearch] = useState('');
  const day = plan.circles[night];
  const issues = report.issues[night];
  const sel = selected && selected.night === night ? selected : null;

  const detailColumns = useMemo(() => {
    const cols = settings.spreadRules.filter((r) => r.importance > 0 || r.maxSame !== null).map((r) => r.column);
    return settings.roleColumn && !cols.includes(settings.roleColumn) ? [settings.roleColumn, ...cols] : cols;
  }, [settings]);

  /** For the selected person: what happens if we swap with each other person this night. */
  const outcomes = useMemo(() => {
    const map = new Map<number, Outcome>();
    if (!sel) return map;
    for (let g = 0; g < day.length; g++) {
      if (g === sel.circle) continue;
      for (const p of day[g]) {
        const next = evaluatePlan(problem, swapInCircles(problem, plan, night, [sel.person, p]));
        const better =
          next.hardCount < report.hardCount ||
          (next.hardCount === report.hardCount && next.softCount < report.softCount);
        map.set(p, next.hardCount > report.hardCount ? 'worse' : better ? 'better' : 'same');
      }
    }
    return map;
  }, [sel, day, problem, plan, night, report]);

  const hardByNight = report.issues.map((d) => d.flat().filter((i) => i.level === 'hard').length);
  const met = useMemo(() => projectMeetings(problem, plan.circles.flat()), [problem, plan]);
  const query = search.trim();

  function clickPerson(circle: number, person: number) {
    if (!sel) return setSelected({ night, circle, person });
    if (sel.person === person) return setSelected(null);
    if (sel.circle === circle) return setSelected({ night, circle, person });
    onChange(swapInCircles(problem, plan, night, [sel.person, person]));
    setSelected(null);
  }

  function moveHere(circle: number) {
    if (!sel || sel.circle === circle) return;
    if (day[sel.circle].length <= 1) return;
    onChange(moved(problem, plan, night, sel.person, circle));
    setSelected(null);
  }

  const lockOf = (name: string) => settings.circleLocks.find((l) => l.name === name && l.night === night);

  function toggleLock(name: string, circle: number) {
    const others = settings.circleLocks.filter((l) => !(l.name === name && l.night === night));
    onLocksChange(lockOf(name) ? others : [...others, { name, night, circle }]);
  }

  function setLeader(circle: number, person: number) {
    const leaders = plan.leaders.map((l, d) => (d === night ? l.map((x, g) => (g === circle ? person : x)) : l));
    onChange({ circles: plan.circles, leaders });
  }

  return (
    <div className="space-y-5">
      {/* ---- title + actions */}
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">ผลการจัดวง</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            {report.hardCount === 0 ? (
              <Badge tone="ok">✓ ผ่านกฎสำคัญครบทุกคืน</Badge>
            ) : (
              <Badge tone="hard">ผิดกฎสำคัญ {report.hardCount} จุด</Badge>
            )}
            {report.softCount > 0 && <Badge tone="soft">ควรปรับ {report.softCount} จุด</Badge>}
            <Badge>
              {plan.circles.length} คืน · {day.length} วง · {people.length} คน
            </Badge>
            {met && (
              <Badge>
                คนในวงอยู่โครงเดียวกันเฉลี่ย {met.average.toFixed(2)} วัน (ทั้งค่าย {campMeetings(problem).toFixed(2)})
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={onUndo} disabled={!canUndo}>
            ↶ ย้อนกลับ
          </Button>
          <Button size="sm" onClick={onEditSettings}>
            ตั้งค่า
          </Button>
          <Button size="sm" onClick={() => onRerollNight(night)} disabled={plan.circles.length !== settings.nights}>
            สุ่มคืนที่ {night + 1} ใหม่
          </Button>
          <Button size="sm" onClick={onRegenerate}>
            จัดใหม่ทั้งหมด
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            พิมพ์
          </Button>
          <Button size="sm" variant="primary" onClick={onExport}>
            ดาวน์โหลด Excel
          </Button>
        </div>
      </div>

      {/* ---- night tabs */}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {plan.circles.map((_, d) => (
          <button
            key={d}
            type="button"
            onClick={() => {
              setNight(d);
              setSelected(null);
            }}
            className={cx(
              'relative rounded-lg border px-4 py-2 text-sm font-medium transition-colors',
              d === night ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink hover:border-line-strong',
            )}
          >
            คืนที่ {d + 1}
            {hardByNight[d] > 0 && (
              <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-hard px-1 text-[11px] text-white">
                {hardByNight[d]}
              </span>
            )}
          </button>
        ))}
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

      <p className="text-sm text-ink-soft print:hidden">
        {sel ? (
          <>
            เลือก <b className="text-ink">{people[sel.person].name}</b> แล้ว — คลิกคนในวงอื่นเพื่อสลับ (
            <span className="text-ok">เขียว = ดีขึ้น</span>, <span className="text-hard">แดง = ผิดกฎ</span>) หรือกด
            &quot;ย้ายมาวงนี้&quot; · คลิกชื่อเดิมเพื่อยกเลิก
          </>
        ) : (
          <>คลิกชื่อแล้วคลิกอีกคนในวงอื่นเพื่อสลับ หรือลากชื่อไปวางทับ · กด ☆ เพื่อตั้งเป็นคนนำวง · กดกุญแจเพื่อล็อกคนไว้วงนี้ตอนจัดใหม่</>
        )}
      </p>

      <h2 className="hidden text-xl font-semibold print:block">
        {CAMP_NAME} — วงคุยคืนที่ {night + 1}
      </h2>

      {/* ---- circles */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4 print:grid-cols-3">
        {day.map((circle, g) => {
          const list = issues[g] ?? [];
          const hard = list.filter((i) => i.level === 'hard');
          const soft = list.filter((i) => i.level === 'soft');
          const leader = plan.leaders[night]?.[g] ?? null;
          const staffIn = circle.filter((p) => problem.isStaff[p]).length;
          const metHere = showDetails ? projectMeetings(problem, [circle]) : null;
          const canMoveHere = sel && sel.circle !== g && day[sel.circle].length > 1;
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
                hard.length > 0 ? 'border-hard/60 ring-1 ring-hard/20' : 'border-line',
              )}
            >
              <header className="mb-2 flex items-center justify-between gap-2 px-1">
                <div className="font-semibold">วง {g + 1}</div>
                <div className="flex items-center gap-1.5 text-xs text-ink-soft">
                  {problem.staffCount > 0 && <span>สตาฟ {staffIn}</span>}
                  <span>· {circle.length} คน</span>
                </div>
              </header>
              <ul className="space-y-1">
                {circle.map((p) => {
                  const person = people[p];
                  const isLeader = leader === p;
                  const isSel = sel?.person === p;
                  const outcome = outcomes.get(p);
                  const match = query !== '' && person.name.includes(query);
                  return (
                    <li
                      key={p}
                      draggable
                      onDragStart={() => afterDragStart(() => setSelected({ night, circle: g, person: p }))}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (sel && sel.circle !== g) {
                          onChange(swapInCircles(problem, plan, night, [sel.person, p]));
                          setSelected(null);
                        }
                      }}
                      className={cx(
                        'group flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-sm transition-colors select-none',
                        isSel
                          ? 'border-accent bg-accent text-white'
                          : outcome === 'better'
                            ? 'border-ok/50 bg-ok-soft'
                            : outcome === 'worse'
                              ? 'border-hard/30 bg-hard-soft/60 text-ink-soft'
                              : isLeader
                                ? 'border-accent/30 bg-accent-soft'
                                : 'border-transparent hover:border-line hover:bg-paper',
                        query !== '' && !match && !isSel && 'opacity-35',
                        match && 'ring-2 ring-accent',
                      )}
                      onClick={() => clickPerson(g, p)}
                    >
                      <button
                        type="button"
                        title={isLeader ? 'คนนำวง' : 'ตั้งเป็นคนนำวง'}
                        aria-label={isLeader ? `${person.name} เป็นคนนำวง` : `ตั้ง ${person.name} เป็นคนนำวง`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLeader) setLeader(g, p);
                        }}
                        className={cx(
                          'mt-px shrink-0 text-base leading-none',
                          isLeader ? (isSel ? 'text-white' : 'text-accent') : 'text-line-strong opacity-0 group-hover:opacity-100 print:hidden',
                        )}
                      >
                        {isLeader ? '★' : '☆'}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={cx('truncate', isLeader && 'font-semibold')}>{person.name}</span>
                          {problem.isStaff[p] === 1 && (
                            <span
                              className={cx(
                                'rounded px-1 text-[10px] font-medium',
                                isSel ? 'bg-white/20 text-white' : 'bg-paper text-ink-soft',
                              )}
                            >
                              สตาฟ
                            </span>
                          )}
                        </div>
                        {showDetails && (
                          <div className={cx('mt-0.5 text-xs', isSel ? 'text-white/80' : 'text-ink-soft')}>
                            {detailColumns
                              .map((c) => person.attrs[c])
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        title={lockOf(person.name) ? 'ล็อกไว้วงนี้คืนนี้ (กดเพื่อปลด)' : 'ล็อกไว้วงนี้คืนนี้'}
                        aria-label={lockOf(person.name) ? `ปลดล็อก ${person.name}` : `ล็อก ${person.name}`}
                        aria-pressed={!!lockOf(person.name)}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLock(person.name, g);
                        }}
                        className={cx(
                          'shrink-0 text-sm leading-5 print:hidden',
                          !lockOf(person.name) && 'opacity-0 group-hover:opacity-50 focus-visible:opacity-100',
                        )}
                      >
                        {lockOf(person.name) ? '🔒' : '🔓'}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {metHere && (
                <p className="mt-2 px-1 text-xs text-ink-soft print:hidden">
                  อยู่โครงเดียวกันเฉลี่ย {metHere.average.toFixed(1)} วัน
                  {metHere.most &&
                    ` มากสุด ${people[metHere.most.a].name} – ${people[metHere.most.b].name} ${metHere.most.days} วัน`}
                </p>
              )}
              {canMoveHere && (
                <button
                  type="button"
                  onClick={() => moveHere(g)}
                  className="mt-2 rounded-lg border border-dashed border-line-strong py-1.5 text-xs text-ink-soft hover:border-accent hover:text-accent print:hidden"
                >
                  + ย้าย {people[sel.person].name} มาวงนี้
                </button>
              )}
              {list.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-line pt-2 text-xs print:hidden">
                  {hard.map((i) => (
                    <li key={i.message} className="text-hard">
                      ● {i.message}
                    </li>
                  ))}
                  {soft.slice(0, 3).map((i) => (
                    <li key={i.message} className="text-soft">
                      ○ {i.message}
                    </li>
                  ))}
                  {soft.length > 3 && <li className="text-ink-soft">…อีก {soft.length - 3} ข้อ</li>}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
