'use client';
import { newProject } from '@/lib/defaults';
import type { NoConsecutive, Project, RotationSettings } from '@/lib/types';
import { Button, Card, Chip, Field, NumberInput, Toggle, cx, inputClass } from './ui';

/** Days, projects (how many groups they take, when they are closed) and forbidden order. */
export default function RotationSettingsView({
  rotation,
  groups,
  onChange,
}: {
  rotation: RotationSettings;
  groups: number;
  onChange: (rotation: RotationSettings) => void;
}) {
  return (
    <div className="space-y-6 print:hidden">
      <Projects rotation={rotation} groups={groups} onChange={onChange} />
      <Consecutive rotation={rotation} onChange={onChange} />
    </div>
  );
}

function Projects({
  rotation,
  groups,
  onChange,
}: {
  rotation: RotationSettings;
  groups: number;
  onChange: (rotation: RotationSettings) => void;
}) {
  const { projects, days } = rotation;
  const setProject = (id: string, patch: Partial<Project>) =>
    onChange({ ...rotation, projects: projects.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  function remove(id: string) {
    onChange({
      ...rotation,
      projects: projects.filter((p) => p.id !== id),
      noConsecutive: rotation.noConsecutive.filter((r) => r.from !== id && r.to !== id),
      locks: Object.fromEntries(Object.entries(rotation.locks).filter(([, p]) => p !== id)),
    });
  }

  return (
    <Card
      title="โครงและวัน"
      description={`มี ${groups} กลุ่ม (จากขั้นจัดกลุ่ม) กำหนดได้ว่าแต่ละโครงรับกี่กลุ่มต่อวัน และวันไหนปิด`}
      actions={
        <Field label="จำนวนวัน">
          <NumberInput className="w-24" value={days} min={1} max={30} onChange={(v) => onChange({ ...rotation, days: v ?? 1 })} />
        </Field>
      }
    >
      <div className="divide-y divide-line">
        {projects.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3">
            <input
              aria-label="ชื่อโครง"
              className={cx(inputClass, 'h-9 w-48')}
              value={p.name}
              onChange={(e) => setProject(p.id, { name: e.target.value })}
            />
            <div className="flex items-center gap-2 text-sm text-ink-soft">
              รับ
              <NumberInput className="h-9 w-16" value={p.min} min={0} onChange={(v) => setProject(p.id, { min: v ?? 0 })} />
              ถึง
              <NumberInput
                className="h-9 w-24"
                value={p.max}
                min={0}
                allowEmpty
                placeholder="ไม่จำกัด"
                onChange={(max) => setProject(p.id, { max })}
              />
              กลุ่ม/วัน
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-ink-soft">
              ปิดวันที่
              {Array.from({ length: days }, (_, d) => (
                <Chip
                  key={d}
                  tone="hard"
                  on={p.closedDays.includes(d)}
                  onClick={() =>
                    setProject(p.id, {
                      closedDays: p.closedDays.includes(d) ? p.closedDays.filter((x) => x !== d) : [...p.closedDays, d],
                    })
                  }
                >
                  {d + 1}
                </Chip>
              ))}
            </div>
            <button type="button" className="ml-auto text-sm text-ink-soft hover:text-hard" onClick={() => remove(p.id)}>
              ลบ
            </button>
          </div>
        ))}
      </div>
      <Button
        className="mt-3"
        size="sm"
        onClick={() => onChange({ ...rotation, projects: [...projects, newProject(`โครง ${projects.length + 1}`)] })}
      >
        + เพิ่มโครง
      </Button>
      <div className="mt-5 border-t border-line pt-4">
        <Toggle
          checked={rotation.meetAll ?? true}
          onChange={(meetAll) => onChange({ ...rotation, meetAll })}
          label="ให้ทุกกลุ่มได้เจอกัน"
          description="พยายามให้ทุกคู่กลุ่มได้อยู่โครงเดียวกันอย่างน้อย 1 วัน อาจมีบางกลุ่มไปโครงเดิมสองวันติดเพื่อให้เจอกันครบ โครงที่ต้องมีคนทุกวัน ให้ตั้ง &quot;รับ&quot; อย่างน้อย 1 กลุ่ม"
        />
      </div>
    </Card>
  );
}

function Consecutive({ rotation, onChange }: { rotation: RotationSettings; onChange: (rotation: RotationSettings) => void }) {
  const { projects, noConsecutive } = rotation;
  const setRule = (i: number, patch: Partial<NoConsecutive>) =>
    onChange({ ...rotation, noConsecutive: noConsecutive.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const projectSelect = (value: string, label: string, change: (id: string) => void) => (
    <select aria-label={label} className={cx(inputClass, 'h-9')} value={value} onChange={(e) => change(e.target.value)}>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );

  return (
    <Card
      title="โครงที่ห้ามไปติดกัน"
      description="เช่น สวัสดิการแล้วต่อด้วยก่อสร้างวันถัดไป จะเหนื่อยเกินไป (กฎเหล็ก) ส่วนการไปโครงเดิมสองวันติด โปรแกรมเลี่ยงให้เท่าที่ทำได้ ถ้าโครงไหนห้ามเด็ดขาด ให้เลือกโครงเดียวกันทั้งสองช่อง"
    >
      <div className="space-y-2">
        {noConsecutive.map((rule, i) => (
          <div key={i} className="flex flex-wrap items-center gap-3 text-sm">
            {projectSelect(rule.from, 'โครงวันแรก', (from) => setRule(i, { from }))}
            <span className="text-ink-soft">{rule.bothWays ? '↔' : '→'}</span>
            {projectSelect(rule.to, 'โครงวันถัดไป', (to) => setRule(i, { to }))}
            <label className="flex items-center gap-2 text-ink-soft">
              <input
                type="checkbox"
                className="h-4 w-4 accent-accent"
                checked={rule.bothWays}
                onChange={(e) => setRule(i, { bothWays: e.target.checked })}
              />
              ห้ามสลับลำดับด้วย
            </label>
            <button
              type="button"
              className="text-ink-soft hover:text-hard"
              aria-label="ลบเงื่อนไขนี้"
              onClick={() => onChange({ ...rotation, noConsecutive: noConsecutive.filter((_, j) => j !== i) })}
            >
              ลบ
            </button>
          </div>
        ))}
      </div>
      <Button
        className={cx(noConsecutive.length > 0 && 'mt-3')}
        size="sm"
        disabled={projects.length < 2}
        onClick={() =>
          onChange({
            ...rotation,
            noConsecutive: [...noConsecutive, { from: projects[0].id, to: projects[1].id, bothWays: false }],
          })
        }
      >
        + เพิ่มเงื่อนไข
      </Button>
    </Card>
  );
}
