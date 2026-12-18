'use client';
import { useState } from 'react';
import { distinctValues, groupSettingsFor, newSkill, resizeGroupNames, skillWordsInOrder } from '@/lib/defaults';
import type { GroupProblem } from '@/lib/groups';
import {
  skillMax,
  type GroupSettings,
  type Importance,
  type Person,
  type Settings,
  type SkillRule,
} from '@/lib/types';
import ForbiddenPairs from './ForbiddenPairs';
import SpreadRulesEditor, { IMPORTANCE_OPTIONS } from './SpreadRulesEditor';
import { Badge, Button, Card, Chip, Field, NumberInput, Segmented, cx, inputClass } from './ui';


export default function GroupSettingsView({
  headers,
  people,
  settings,
  group,
  problem,
  onChange,
  onSettingsChange,
}: {
  headers: string[];
  people: Person[];
  settings: Settings;
  group: GroupSettings;
  problem: GroupProblem;
  onChange: (group: GroupSettings) => void;
  onSettingsChange: (settings: Settings) => void;
}) {
  const set = <K extends keyof GroupSettings>(key: K, value: GroupSettings[K]) => onChange({ ...group, [key]: value });
  const members = problem.members.map((id) => people[id]);
  const roleValues = settings.roleColumn ? distinctValues(people, settings.roleColumn) : [];
  const G = group.groupNames.length;
  const base = Math.floor(members.length / G);
  const extra = members.length % G;

  function setCount(count: number) {
    onChange({
      ...group,
      groupNames: resizeGroupNames(group.groupNames, count),
      locks: Object.fromEntries(Object.entries(group.locks).filter(([, g]) => g < count)),
    });
  }

  /** Another house column means other group names and other people already placed. */
  function setHouseColumn(houseColumn: string) {
    onChange(groupSettingsFor(headers, people, settings, { ...group, houseColumn, groupNames: [], locks: undefined }));
  }

  return (
    <div className="space-y-6">
      <Card title="กลุ่มและสมาชิก" description="กลุ่มถาวรที่อยู่ด้วยกันทั้งค่าย ผลที่ได้จะเติมลงคอลัมน์บ้านให้เอง">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="จำนวนกลุ่ม">
            <NumberInput value={G} min={2} max={Math.max(2, Math.min(50, people.length))} onChange={(v) => setCount(v ?? 2)} />
          </Field>
          <Field label="คอลัมน์กลุ่ม/บ้าน" hint="คนที่มีค่าในคอลัมน์นี้อยู่แล้วจะถูกล็อกไว้กลุ่มนั้น">
            <select className={cx(inputClass, 'w-full')} value={group.houseColumn} onChange={(e) => setHouseColumn(e.target.value)}>
              {headers
                .filter((h) => h !== settings.nameColumn && h !== settings.roleColumn)
                .map((h) => (
                  <option key={h}>{h}</option>
                ))}
            </select>
          </Field>
          {roleValues.length > 0 && (
            <div>
              <span className="mb-1.5 block text-sm font-medium">ใครเข้ากลุ่มบ้าง</span>
              <div className="flex flex-wrap gap-2">
                {roleValues.map((v) => (
                  <Chip
                    key={v}
                    on={group.memberRoles.includes(v)}
                    onClick={() =>
                      set(
                        'memberRoles',
                        group.memberRoles.includes(v) ? group.memberRoles.filter((r) => r !== v) : [...group.memberRoles, v],
                      )
                    }
                  >
                    {v}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 text-sm text-ink-soft">
          <b className="text-ink">{members.length} คน</b> แบ่งเป็น {G} กลุ่ม: กลุ่มละ {base}
          {extra > 0 ? `–${base + 1}` : ''} คน
        </p>
        <div className="mt-4 border-t border-line pt-4">
          <span className="mb-1.5 block text-sm font-medium">ชื่อกลุ่ม</span>
          <div className="flex flex-wrap gap-2">
            {group.groupNames.map((name, g) => (
              <input
                key={g}
                aria-label={`ชื่อกลุ่มที่ ${g + 1}`}
                className={cx(inputClass, 'h-9 w-32')}
                value={name}
                onChange={(e) => set('groupNames', group.groupNames.map((x, i) => (i === g ? e.target.value : x)))}
              />
            ))}
          </div>
        </div>
      </Card>

      <Skills headers={headers} members={members} settings={settings} group={group} onChange={onChange} />

      <Card
        title="คละคุณสมบัติ"
        description="แต่ละกลุ่มจะได้สัดส่วนใกล้เคียงกับทั้งค่าย ยิ่งสำคัญมากยิ่งพยายามให้เท่ากัน ช่อง &quot;ไม่เกิน&quot; คือกฎเหล็ก (เว้นว่าง = ไม่จำกัด)"
      >
        <SpreadRulesEditor
          people={members}
          settings={settings}
          rules={group.spreadRules}
          unit="กลุ่ม"
          onChange={(rules) => set('spreadRules', rules)}
        />
      </Card>

      <Locks members={members} group={group} onChange={(locks) => set('locks', locks)} />

      <ForbiddenPairs
        people={people}
        pairs={settings.forbiddenPairs}
        detail={(p) => p.attrs[settings.roleColumn] ?? ''}
        onChange={(forbiddenPairs) => onSettingsChange({ ...settings, forbiddenPairs })}
      />
    </div>
  );
}

function Skills({
  headers,
  members,
  settings,
  group,
  onChange,
}: {
  headers: string[];
  members: Person[];
  settings: Settings;
  group: GroupSettings;
  onChange: (group: GroupSettings) => void;
}) {
  const setSkill = (column: string, patch: Partial<SkillRule>) =>
    onChange({ ...group, skills: group.skills.map((s) => (s.column === column ? { ...s, ...patch } : s)) });

  // A column is either a skill (words have levels) or a plain "mix it" column, never both.
  function addSkill(column: string) {
    onChange({
      ...group,
      skills: [...group.skills, newSkill(members, column)],
      spreadRules: group.spreadRules.filter((r) => r.column !== column),
    });
  }
  function removeSkill(column: string) {
    onChange({
      ...group,
      skills: group.skills.filter((s) => s.column !== column),
      spreadRules: [...group.spreadRules, { column, importance: 0, maxSame: null }],
    });
  }

  const used = new Set([settings.nameColumn, settings.roleColumn, group.houseColumn, ...group.skills.map((s) => s.column)]);
  const available = headers.filter((h) => !used.has(h));

  return (
    <Card
      title="ทักษะ"
      description="บอกว่าคำไหนในไฟล์เท่ากับระดับไหน โปรแกรมเดาไว้ให้แล้ว เช็กอีกทีก่อนจัด (ช่องว่าง = ระดับ 0)"
      actions={
        available.length > 0 && (
          <select
            aria-label="เพิ่มคอลัมน์ทักษะ"
            className={cx(inputClass, 'h-9')}
            value=""
            onChange={(e) => e.target.value && addSkill(e.target.value)}
          >
            <option value="">+ เพิ่มคอลัมน์ทักษะ</option>
            {available.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        )
      }
    >
      {group.skills.length === 0 && <p className="text-sm text-ink-soft">ยังไม่มีคอลัมน์ทักษะ</p>}
      <div className="divide-y divide-line">
        {group.skills.map((skill) => {
          const { requireLevel } = skill;
          const max = skillMax(skill);
          const levels = Array.from({ length: max + 1 }, (_, l) => l);
          const words = skillWordsInOrder(members, skill.column);
          const good =
            requireLevel === null
              ? 0
              : members.filter((p) => (skill.levels[p.attrs[skill.column] ?? ''] ?? 0) >= requireLevel).length;
          return (
            <div key={skill.column} className="space-y-3 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="min-w-[160px] flex-1 font-medium">{skill.column}</div>
                <div className="flex items-center gap-2 text-sm text-ink-soft">
                  ให้ผลรวมใกล้กัน
                  <Segmented<Importance>
                    size="sm"
                    value={skill.importance}
                    onChange={(importance) => setSkill(skill.column, { importance })}
                    options={IMPORTANCE_OPTIONS}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-ink-soft">
                  ทุกกลุ่มต้องมี
                  <select
                    className={cx(inputClass, 'h-9')}
                    value={requireLevel ?? ''}
                    onChange={(e) =>
                      setSkill(skill.column, {
                        requireLevel: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  >
                    <option value="">ไม่บังคับ</option>
                    {levels.slice(1).map((l) => (
                      <option key={l} value={l}>
                        ระดับ {l}
                        {l < max ? ' ขึ้นไป' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {requireLevel !== null && (
                  <Badge tone={good >= group.groupNames.length ? 'ok' : 'soft'}>มี {good} คน</Badge>
                )}
                <button type="button" className="text-sm text-ink-soft hover:text-hard" onClick={() => removeSkill(skill.column)}>
                  เอาออก
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                <span>
                  พบ {words.length} คำตอบในคอลัมน์ จึงมี <b className="text-ink">{max + 1} ระดับ ({levelRange(max)})</b>{' '}
                  เรียงจากทำไม่ได้ (0) ไปเก่งที่สุด ({max}) ให้แล้ว ถ้าเรียงผิดแก้ที่คำนั้นได้
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {words.map((word) => (
                  <label key={word} className="flex items-center gap-2 rounded-lg border border-line bg-paper py-1 pr-1 pl-3 text-sm">
                    <span>
                      {word}{' '}
                      <span className="text-xs text-ink-soft">({members.filter((p) => p.attrs[skill.column] === word).length})</span>
                    </span>
                    <select
                      className="h-8 rounded-md border border-line bg-white px-2 text-sm"
                      value={skill.levels[word] ?? 0}
                      onChange={(e) =>
                        setSkill(skill.column, { levels: { ...skill.levels, [word]: Number(e.target.value) } })
                      }
                    >
                      {levels.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Locks({
  members,
  group,
  onChange,
}: {
  members: Person[];
  group: GroupSettings;
  onChange: (locks: Record<string, number>) => void;
}) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState(0);
  const names = new Set(members.map((p) => p.name));
  const locked = Object.entries(group.locks).filter(([n, g]) => names.has(n) && g < group.groupNames.length);
  const g = Math.min(target, group.groupNames.length - 1);

  function add() {
    if (!names.has(name)) return;
    onChange({ ...group.locks, [name]: g });
    setName('');
  }

  return (
    <Card
      title="ล็อกคนไว้ในกลุ่ม"
      description="คนที่มีบ้านในไฟล์อยู่แล้วถูกล็อกไว้ให้ คนอื่นโปรแกรมเลือกกลุ่มให้ ในหน้าผลกดรูปกุญแจเพื่อล็อกได้เหมือนกัน"
      actions={
        locked.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => onChange({})}>
            ปลดล็อกทั้งหมด
          </Button>
        )
      }
    >
      <datalist id="member-names">
        {members.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="ชื่อ">
          <input
            className={cx(inputClass, 'w-52')}
            list="member-names"
            value={name}
            placeholder="พิมพ์ชื่อ"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
        </Field>
        <Field label="กลุ่ม">
          <select className={cx(inputClass, 'w-40')} value={g} onChange={(e) => setTarget(Number(e.target.value))}>
            {group.groupNames.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Button onClick={add} disabled={!names.has(name)}>
          ล็อก
        </Button>
      </div>
      {locked.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {locked.map(([n, at]) => (
            <li key={n} className="flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-1 text-sm">
              {n} → {group.groupNames[at]}
              <button
                type="button"
                className="text-ink-soft hover:text-hard"
                aria-label={`ปลดล็อก ${n}`}
                onClick={() => onChange(Object.fromEntries(Object.entries(group.locks).filter(([x]) => x !== n)))}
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

/** "0, 1, 2, 3" for a few levels, "0–9" for many. */
function levelRange(max: number): string {
  return max <= 4 ? Array.from({ length: max + 1 }, (_, l) => l).join(', ') : `0–${max}`;
}
