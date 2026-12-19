'use client';
import { useState } from 'react';
import { resizeNightRules } from '@/lib/defaults';
import { circleSizesFor, settingsWarnings } from '@/lib/problem';
import type { ProjectDays } from '@/lib/projectDays';
import type { CircleLock, Importance, Person, Settings } from '@/lib/types';
import ForbiddenPairs from './ForbiddenPairs';
import PersonPicker from './PersonPicker';
import SpreadRulesEditor, { IMPORTANCE_OPTIONS } from './SpreadRulesEditor';
import { Button, Card, Field, NumberInput, Segmented, Toggle, Warnings, cx, inputClass } from './ui';

export default function SettingsStep({
  people,
  settings,
  note,
  projectDays,
  emptyRotationCells,
  onRotation,
  onChange,
  onGenerate,
  hasPlan,
  onShowPlan,
}: {
  people: Person[];
  settings: Settings;
  /** Extra warning from the app, e.g. groups not made yet. */
  note: string | null;
  /** null = no rotation table yet. */
  projectDays: ProjectDays | null;
  emptyRotationCells: number;
  onRotation: () => void;
  onChange: (s: Settings) => void;
  onGenerate: () => void;
  hasPlan: boolean;
  onShowPlan: () => void;
}) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });

  const sizes = circleSizesFor(people.length, settings.circleSize);
  const sizeSummary = summarizeSizes(sizes);
  const warnings = settingsWarnings(people, settings);
  const unplaced = projectDays ? people.length - projectDays.byGroup - projectDays.byProject : 0;

  function setNights(nights: number) {
    onChange({ ...settings, nights, nightRules: resizeNightRules(settings.nightRules, nights) });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">ตั้งค่าวงคุยกลางคืน</h1>
          <p className="mt-1 text-sm text-ink-soft">
            ทุกอย่างในหน้านี้จะถูกบันทึกลงไฟล์ Excel ตอนดาวน์โหลด ปีหน้าอัปโหลดไฟล์นั้นกลับมาก็ได้ค่าเดิม
          </p>
        </div>
        <div className="flex gap-3">
          {hasPlan && <Button onClick={onShowPlan}>ดูผลเดิม</Button>}
          <Button variant="primary" size="lg" onClick={onGenerate} disabled={people.length < 2}>
            {hasPlan ? 'จัดวงใหม่ทั้งหมด' : 'เริ่มจัดวง'}
          </Button>
        </div>
      </div>

      <Warnings items={note ? [note, ...warnings] : warnings} />

      <Card title="รูปแบบวง" description="วงละกี่คน จัดกี่คืน">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="จำนวนคืน">
            <NumberInput value={settings.nights} min={1} max={30} onChange={(v) => setNights(v ?? 1)} />
          </Field>
          <Field label="คนต่อวง (อย่างน้อย)">
            <NumberInput
              value={settings.circleSize}
              min={2}
              max={Math.max(2, people.length)}
              onChange={(v) => set('circleSize', v ?? 2)}
            />
          </Field>
          <Field label="เวลาคิดสูงสุด (วินาที)" hint="นานขึ้น = ผลดีขึ้นเล็กน้อย">
            <NumberInput value={settings.timeLimitSec} min={2} max={120} onChange={(v) => set('timeLimitSec', v ?? 10)} />
          </Field>
        </div>
        <p className="mt-3 text-sm text-ink-soft">
          ได้ <b className="text-ink">{sizes.length} วง</b> ต่อคืน: {sizeSummary}
        </p>
        <div className="mt-4 border-t border-line pt-4">
          <Toggle
            checked={settings.avoidRepeat}
            onChange={(v) => set('avoidRepeat', v)}
            label="ห้ามเจอคนเดิมซ้ำ"
            description="สองคนที่เคยอยู่วงเดียวกันแล้ว จะไม่ถูกจัดให้อยู่วงเดียวกันอีกในคืนอื่น"
          />
        </div>
      </Card>

      <Card
        title="กฎรายคืน"
        description="คืนแรก ๆ ยังไม่สนิทกัน ให้มีสตาฟช่วยทุกวง คืนหลัง ๆ ปล่อยให้ทุกคนเท่ากัน"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-soft">
                <th className="py-2 pr-4 font-medium">คืน</th>
                <th className="px-4 py-2 font-medium">มีสตาฟทุกวง (และกระจายสตาฟให้ทั่ว)</th>
                <th className="px-4 py-2 font-medium">แนะนำคนนำวงเป็นสตาฟก่อน</th>
              </tr>
            </thead>
            <tbody>
              {settings.nightRules.slice(0, settings.nights).map((rule, d) => (
                <tr key={d} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-4 font-medium">คืนที่ {d + 1}</td>
                  {(['staffEveryCircle', 'leaderPrefersStaff'] as const).map((key) => (
                    <td key={key} className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-accent"
                        checked={rule[key]}
                        onChange={(e) =>
                          set(
                            'nightRules',
                            settings.nightRules.map((r, i) => (i === d ? { ...r, [key]: e.target.checked } : r)),
                          )
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="คละคุณสมบัติ"
        description="ยิ่งสำคัญมาก โปรแกรมยิ่งพยายามไม่ให้คนที่ค่าเหมือนกันอยู่วงเดียวกัน ช่อง &quot;ไม่เกิน&quot; คือกฎเหล็ก (เว้นว่าง = ไม่จำกัด)"
      >
        <SpreadRulesEditor
          people={people}
          settings={settings}
          rules={settings.spreadRules}
          unit="วง"
          onChange={(rules) => set('spreadRules', rules)}
        />
      </Card>

      <Card
        title="เคยเจอกันที่โครงแล้ว"
        description="ดูจากตารางเวียนโครงว่าใครอยู่โครงเดียวกันกี่วัน ยิ่งสำคัญมาก โปรแกรมยิ่งพยายามให้วงมีแต่คนที่ยังไม่ค่อยได้เจอกันที่โครง"
      >
        <Segmented<Importance>
          value={settings.metAtProject}
          onChange={(v) => set('metAtProject', v)}
          options={IMPORTANCE_OPTIONS}
        />
        <p className="mt-3 text-sm text-ink-soft">
          {projectDays ? (
            <>
              นับ {projectDays.byGroup} คนตามตารางของกลุ่มตัวเอง
              {projectDays.byProject > 0 && ` และ ${projectDays.byProject} คนที่ประจำโครงเดิมทุกวัน`}
              {unplaced > 0 && ` อีก ${unplaced} คนไม่รู้ว่าอยู่โครงไหน จึงไม่นับ`}
              {emptyRotationCells > 0 && ` (ตารางยังว่าง ${emptyRotationCells} ช่อง)`}
            </>
          ) : (
            <>
              ยังไม่มีตารางเวียนโครง ข้อนี้จึงยังไม่มีผล{' '}
              <button type="button" className="underline hover:text-ink" onClick={onRotation}>
                ไปทำตาราง
              </button>
            </>
          )}
        </p>
      </Card>

      <CircleLocks
        people={people}
        settings={settings}
        circles={sizes.length}
        onChange={(locks) => set('circleLocks', locks)}
      />

      <ForbiddenPairs
        people={people}
        pairs={settings.forbiddenPairs}
        detail={(p) => p.attrs[settings.roleColumn] ?? ''}
        onChange={(p) => set('forbiddenPairs', p)}
      />

      <div className="flex justify-end pb-6">
        <Button variant="primary" size="lg" onClick={onGenerate} disabled={people.length < 2}>
          {hasPlan ? 'จัดวงใหม่ทั้งหมด' : 'เริ่มจัดวง'}
        </Button>
      </div>
    </div>
  );
}

function summarizeSizes(sizes: number[]): string {
  const counts = new Map<number, number>();
  sizes.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([size, count]) => `วงละ ${size} คน ${count} วง`)
    .join(', ');
}

/** Fix a person in one circle on one night, e.g. A sits in circle 1 on night 2. */
function CircleLocks({
  people,
  settings,
  circles,
  onChange,
}: {
  people: Person[];
  settings: Settings;
  circles: number;
  onChange: (locks: CircleLock[]) => void;
}) {
  const [name, setName] = useState('');
  const [nightState, setNight] = useState(0);
  const [circleState, setCircle] = useState(0);
  const night = Math.min(nightState, settings.nights - 1);
  const circle = Math.min(circleState, circles - 1);
  const locks = settings.circleLocks;
  const valid = people.some((p) => p.name === name);
  const sorted = [...locks].sort((a, b) => a.night - b.night || a.circle - b.circle || a.name.localeCompare(b.name, 'th'));

  function add() {
    if (!valid) return;
    // One lock per person per night: a new one replaces the old one.
    onChange([...locks.filter((l) => !(l.name === name && l.night === night)), { name, night, circle }]);
    setName('');
  }

  return (
    <Card
      title="ล็อกคนไว้ในวง"
      description="เช่น อยากให้ A อยู่วง 1 ของคืนที่ 2 ตอนกดจัดวง โปรแกรมจะไม่ย้ายคนนี้ ในหน้าผลกดรูปกุญแจข้างชื่อเพื่อล็อกได้เหมือนกัน"
      actions={
        locks.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => onChange([])}>
            ปลดล็อกทั้งหมด
          </Button>
        )
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="mb-1.5 block text-sm font-medium">ชื่อ</span>
          <PersonPicker people={people} value={name} onChange={setName} detail={(p) => p.attrs[settings.roleColumn] ?? ''} />
        </div>
        <Field label="คืน">
          <select className={cx(inputClass, 'w-32')} value={night} onChange={(e) => setNight(Number(e.target.value))}>
            {Array.from({ length: settings.nights }, (_, d) => (
              <option key={d} value={d}>
                คืนที่ {d + 1}
              </option>
            ))}
          </select>
        </Field>
        <Field label="วง">
          <select className={cx(inputClass, 'w-28')} value={circle} onChange={(e) => setCircle(Number(e.target.value))}>
            {Array.from({ length: circles }, (_, g) => (
              <option key={g} value={g}>
                วง {g + 1}
              </option>
            ))}
          </select>
        </Field>
        <Button onClick={add} disabled={!valid}>
          ล็อก
        </Button>
      </div>
      {sorted.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {sorted.map((lock) => {
            const fits = lock.night < settings.nights && lock.circle < circles && people.some((p) => p.name === lock.name);
            return (
              <li
                key={`${lock.name}|${lock.night}`}
                className={cx(
                  'flex items-center gap-2 rounded-full border px-3 py-1 text-sm',
                  fits ? 'border-line bg-paper' : 'border-soft/40 bg-soft-soft text-soft',
                )}
              >
                {lock.name} → คืนที่ {lock.night + 1} วง {lock.circle + 1}
                <button
                  type="button"
                  className="text-ink-soft hover:text-hard"
                  aria-label={`ปลดล็อก ${lock.name} คืนที่ ${lock.night + 1}`}
                  onClick={() => onChange(locks.filter((l) => l !== lock))}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
