'use client';
import { useCallback, useMemo, useState } from 'react';
import {
  countProblems,
  problemsCausedBy,
  suggestCircleSwaps,
  suggestGroupSwaps,
  swapInCircles,
  swapInGroups,
  type Checked,
  type Edit,
  type Suggestion,
} from '@/lib/check';
import { distinctValues } from '@/lib/defaults';
import type { GroupProblem } from '@/lib/groups';
import type { Problem } from '@/lib/problem';
import type { GroupPlan, GroupSettings, Issue, Person, Plan, Settings } from '@/lib/types';
import PersonPicker from './PersonPicker';
import { Badge, Button, Card, Field, Segmented, Warnings, cx, inputClass } from './ui';

type Filter = 'new' | 'hard' | 'all';

/** One group, or one circle on one night, that has problems. */
interface Place {
  key: string;
  night: number | null;
  index: number;
  title: string;
  members: number[];
  issues: Issue[];
  fresh: Set<Issue>;
}

/** Check a finished result: correct someone's data, see the problems in one list, pick swaps. */
export default function CheckStep({
  headers,
  people,
  settings,
  group,
  groupProblem,
  problem,
  groupPlan,
  plan,
  now,
  before,
  edits,
  rotationIssues,
  notes,
  canUndo,
  onEdit,
  onGroupPlan,
  onPlan,
  onUndo,
  onExport,
  onGroups,
  onRotation,
  onCircleRules,
}: {
  headers: string[];
  /** As in the sheet. */
  people: Person[];
  settings: Settings;
  group: GroupSettings;
  groupProblem: GroupProblem;
  problem: Problem;
  groupPlan: GroupPlan | null;
  plan: Plan | null;
  now: Checked;
  /** The result before the first change made here, or null when nothing was changed yet. */
  before: Checked | null;
  edits: Edit[];
  rotationIssues: Issue[];
  notes: string[];
  canUndo: boolean;
  onEdit: (person: Person, column: string, value: string) => void;
  onGroupPlan: (plan: GroupPlan) => void;
  onPlan: (plan: Plan) => void;
  onUndo: () => void;
  onExport: () => void;
  onGroups: () => void;
  onRotation: () => void;
  onCircleRules: () => void;
}) {
  const [picked, setPicked] = useState<Filter | null>(null);

  const places = useMemo(() => {
    const caused = before && problemsCausedBy(before, now);
    const place = (night: number | null, index: number, title: string, members: number[], issues: Issue[], fresh?: Issue[]): Place => ({
      key: `${night ?? 'g'}:${index}`,
      night,
      index,
      title,
      members,
      // Broken rules first.
      issues: [...issues].sort((a, b) => Number(b.level === 'hard') - Number(a.level === 'hard')),
      fresh: new Set(fresh),
    });
    return [
      ...now.groups.map((list, g) => place(null, g, group.groupNames[g], groupPlan?.[g] ?? [], list, caused?.groups[g])),
      ...now.circles.flatMap((day, d) =>
        day.map((list, g) => place(d, g, `คืนที่ ${d + 1} วง ${g + 1}`, plan?.circles[d]?.[g] ?? [], list, caused?.circles[d][g])),
      ),
    ].filter((p) => p.issues.length > 0);
  }, [now, before, group.groupNames, groupPlan, plan]);

  const shows: Record<Filter, (p: Place) => boolean> = {
    new: (p) => p.fresh.size > 0,
    hard: (p) => p.issues.some((i) => i.level === 'hard'),
    all: () => true,
  };
  const counts = { new: places.filter(shows.new).length, hard: places.filter(shows.hard).length, all: places.length };
  const filter: Filter = before ? (picked ?? 'new') : picked === 'hard' ? 'hard' : 'all';
  const visible = places.filter(shows[filter]);
  const total = countProblems(now);
  const totalBefore = before && countProblems(before);

  const suggest = useCallback(
    (p: Place) =>
      p.night === null
        ? suggestGroupSwaps({ people, settings, group, plan }, groupProblem, groupPlan!, now, p.index)
        : suggestCircleSwaps(problem, plan!, now, p.night, p.index),
    [people, settings, group, plan, groupProblem, groupPlan, now, problem],
  );

  function apply(place: Place, s: Suggestion) {
    if (place.night === null) onGroupPlan(swapInGroups(groupPlan!, s.chain));
    else onPlan(swapInCircles(problem, plan!, place.night, s.chain));
  }

  const placeName = (night: number | null, g: number) => (night === null ? group.groupNames[g] : `คืนที่ ${night + 1} วง ${g + 1}`);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">ตรวจผลที่จัดไว้แล้ว</h1>
          <p className="mt-1 text-sm text-ink-soft">
            แก้ข้อมูลคนที่ใส่ผิด แล้วดูว่าชนกฎตรงไหน ทุกคนอยู่ที่เดิมจนกว่าคุณจะกดสลับ
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {total.hard === 0 ? <Badge tone="ok">✓ ผ่านกฎสำคัญครบ</Badge> : <Badge tone="hard">ผิดกฎสำคัญ {total.hard} จุด</Badge>}
            {total.soft > 0 && <Badge tone="soft">ควรปรับ {total.soft} จุด</Badge>}
            {totalBefore && (
              <Badge>
                ก่อนแก้: ผิดกฎ {totalBefore.hard} · ควรปรับ {totalBefore.soft}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onUndo} disabled={!canUndo}>
            ↶ ย้อนกลับ
          </Button>
          <Button variant="primary" onClick={onExport}>
            ดาวน์โหลด Excel
          </Button>
        </div>
      </div>

      <Warnings items={notes} />

      <PersonEditor
        headers={headers}
        people={people}
        settings={settings}
        houseColumn={group.houseColumn}
        edits={edits}
        onEdit={onEdit}
      />

      <Card
        title="จุดที่มีปัญหา"
        description={
          <>
            ตรวจตามกฎใน{' '}
            <button type="button" className="underline hover:text-ink" onClick={onGroups}>
              หน้าจัดกลุ่ม
            </button>{' '}
            และ{' '}
            <button type="button" className="underline hover:text-ink" onClick={onCircleRules}>
              ตั้งค่าวงคุย
            </button>
          </>
        }
        actions={
          <Segmented<Filter>
            value={filter}
            onChange={setPicked}
            options={[
              ...(before ? [{ value: 'new' as const, label: `เกิดจากที่แก้ (${counts.new})` }] : []),
              { value: 'hard', label: `ผิดกฎสำคัญ (${counts.hard})` },
              { value: 'all', label: `ทั้งหมด (${counts.all})` },
            ]}
          />
        }
      >
        {visible.length === 0 ? (
          <p className="rounded-xl bg-ok-soft px-4 py-3 text-sm text-ok">
            {filter === 'new'
              ? `✓ ที่แก้ไปไม่ทำให้เกิดปัญหาใหม่${counts.all > 0 ? ` (ยังมีจุดเดิมที่ควรดูอีก ${counts.all} จุด กด "ทั้งหมด")` : ''}`
              : filter === 'hard'
                ? `✓ ไม่มีจุดที่ผิดกฎสำคัญ${counts.all > 0 ? ` (มีจุดที่ควรปรับ ${counts.all} จุด กด "ทั้งหมด")` : ''}`
                : '✓ ไม่พบปัญหา'}
          </p>
        ) : (
          <ul className="space-y-3">
            {visible.map((p) => (
              <PlaceRow
                key={p.key}
                place={p}
                people={now.people}
                openAtFirst={filter === 'new' && visible.length <= 6}
                suggest={suggest}
                placeName={placeName}
                onApply={(s) => apply(p, s)}
              />
            ))}
          </ul>
        )}

        {rotationIssues.length > 0 && (
          <div className="mt-4 border-t border-line pt-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium">ตารางเวียนโครง</span>
              <Button size="sm" onClick={onRotation}>
                เปิดตาราง
              </Button>
            </div>
            <IssueList issues={rotationIssues} />
          </div>
        )}
      </Card>
    </div>
  );
}

function IssueList({ issues, fresh }: { issues: Issue[]; fresh?: Set<Issue> }) {
  return (
    <ul className="mt-1 space-y-0.5 text-sm">
      {issues.map((i) => (
        <li key={i.message} className={i.level === 'hard' ? 'text-hard' : 'text-soft'}>
          {i.level === 'hard' ? '●' : '○'} {i.message}
          {fresh?.has(i) && <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent-strong">ใหม่</span>}
        </li>
      ))}
    </ul>
  );
}

/** A group or circle with its problems, and swaps that would help (worked out when opened). */
function PlaceRow({
  place,
  people,
  openAtFirst,
  suggest,
  placeName,
  onApply,
}: {
  place: Place;
  people: Person[];
  openAtFirst: boolean;
  suggest: (place: Place) => Suggestion[];
  placeName: (night: number | null, g: number) => string;
  onApply: (s: Suggestion) => void;
}) {
  const [openState, setOpen] = useState<boolean | null>(null);
  const open = openState ?? openAtFirst;
  const suggestions = useMemo(() => (open ? suggest(place) : []), [open, suggest, place]);
  // Next to each name, show what the problems here are about, e.g. the gender.
  const columns = [...new Set(place.issues.flatMap((i) => i.column ?? []))];
  const about = (id: number) => columns.map((c) => people[id].attrs[c]).filter(Boolean).join(' · ');
  const person = (id: number) => (
    <>
      <b className="font-medium text-ink">{people[id].name}</b>
      {about(id) && <span className="text-ink-soft"> {about(id)}</span>}
    </>
  );

  return (
    <li
      className={cx(
        'rounded-xl border p-4',
        place.issues.some((i) => i.level === 'hard') ? 'border-hard/40' : 'border-line',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{place.title}</div>
          <IssueList issues={place.issues} fresh={place.fresh} />
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-soft">
            {place.members.map((id) => (
              <span key={id}>{person(id)}</span>
            ))}
          </p>
        </div>
        <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'ซ่อนคู่สลับ' : 'แนะนำคู่สลับ'}
        </Button>
      </div>

      {open && (
        <div className="mt-3 rounded-lg bg-paper p-3 text-sm">
          {suggestions.length === 0 ? (
            <p className="text-ink-soft">ไม่พบการสลับที่ทำให้ปัญหารวมน้อยลง ลองจัดเองในหน้าผล หรือปล่อยไว้ได้ถ้าเป็นแค่ข้อที่ควรปรับ (สีเหลือง)</p>
          ) : (
            <ul className="space-y-2">
              {suggestions.map((s) => (
                <li key={s.chain.join('-')} className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    {s.chain.length === 2 ? (
                      <div>
                        {person(s.chain[0])} <span className="text-ink-soft">↔</span> {person(s.chain[1])}{' '}
                        <span className="text-ink-soft">({placeName(place.night, s.from[1])})</span>
                      </div>
                    ) : (
                      // Three people: say where each one goes.
                      <div className="flex flex-wrap gap-x-3">
                        <span className="text-ink-soft">เวียน {s.chain.length} คน:</span>
                        {s.chain.map((id, i) => (
                          <span key={id}>
                            {person(id)}{' '}
                            <span className="text-ink-soft">→ {placeName(place.night, s.from[(i + 1) % s.from.length])}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="text-xs text-ink-soft">
                      ทั้งหมดเหลือ ผิดกฎ {s.after.hard} · ควรปรับ {s.after.soft}
                      {s.causes.length > 0 && (
                        <span className="text-soft">
                          {' '}
                          — แต่จะเพิ่ม {s.causes.map((c) => `${placeName(c.night, c.place)} ${c.issue.message}`).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button size="sm" variant={s.causes.length > 0 ? 'secondary' : 'primary'} onClick={() => onApply(s)}>
                    สลับ
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** Pick a person, then correct any column except the name and the house. */
function PersonEditor({
  headers,
  people,
  settings,
  houseColumn,
  edits,
  onEdit,
}: {
  headers: string[];
  people: Person[];
  settings: Settings;
  houseColumn: string;
  edits: Edit[];
  onEdit: (person: Person, column: string, value: string) => void;
}) {
  const [name, setName] = useState('');
  const person = people.find((p) => p.name === name);
  const columns = headers.filter((h) => h !== settings.nameColumn && h !== houseColumn);

  return (
    <Card title="แก้ข้อมูลคน" description="เลือกคน แล้วแก้ช่องที่ใส่ผิด รายการปัญหาข้างล่างจะอัปเดตทันที">
      <PersonPicker
        className="w-full max-w-sm"
        people={people}
        value={person?.name ?? ''}
        onChange={setName}
        detail={settings.roleColumn ? (p) => p.attrs[settings.roleColumn] ?? '' : undefined}
      />
      {person && (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {columns.map((column) => (
              <CellField
                key={`${person.name}|${column}|${person.attrs[column]}`}
                column={column}
                value={(person.attrs[column] ?? '').trim()}
                values={distinctValues(people, column)}
                // A role nobody has yet would count as neither staff nor group member.
                allowOther={column !== settings.roleColumn}
                onChange={(value) => onEdit(person, column, value)}
              />
            ))}
          </div>
          {houseColumn && <p className="mt-3 text-xs text-ink-soft">ถ้าจะเปลี่ยน{houseColumn} ให้ย้ายคนในหน้าจัดกลุ่ม</p>}
        </>
      )}
      {edits.length > 0 && (
        <div className="mt-4 border-t border-line pt-3 text-sm">
          <div className="mb-1 font-medium">แก้ไปแล้ว</div>
          <ul className="space-y-0.5 text-ink-soft">
            {edits.map((e) => (
              <li key={`${e.name}|${e.column}`}>
                <b className="font-medium text-ink">{e.name}</b> · {e.column}: {e.from || '(ว่าง)'} →{' '}
                <span className="text-ink">{e.to || '(ว่าง)'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const OTHER = '__other__';
/** Columns with more different values than this (phone numbers…) get a text box instead of a list. */
const MAX_OPTIONS = 40;

/** One cell. Choosing from the values in use avoids typos like "หญิ", which would count as a new value. */
function CellField({
  column,
  value,
  values,
  allowOther,
  onChange,
}: {
  column: string;
  value: string;
  values: string[];
  allowOther: boolean;
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(allowOther && values.length > MAX_OPTIONS);
  const [text, setText] = useState(value);
  const save = () => text.trim() !== value && onChange(text);

  return (
    <Field label={column}>
      {typing ? (
        <input
          className={cx(inputClass, 'w-full')}
          value={text}
          autoFocus={values.length <= MAX_OPTIONS}
          placeholder="พิมพ์แล้วกด Enter"
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      ) : (
        <select
          className={cx(inputClass, 'w-full')}
          value={value}
          onChange={(e) => (e.target.value === OTHER ? setTyping(true) : onChange(e.target.value))}
        >
          <option value="">(ว่าง)</option>
          {values.map((v) => (
            <option key={v}>{v}</option>
          ))}
          {allowOther && <option value={OTHER}>อื่น ๆ (พิมพ์เอง)…</option>}
        </select>
      )}
    </Field>
  );
}
