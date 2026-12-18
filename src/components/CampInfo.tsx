'use client';
import { distinctValues } from '@/lib/defaults';
import { isStaffPerson } from '@/lib/problem';
import type { Person, Settings } from '@/lib/types';
import { Badge, Card, Chip, Field, cx, inputClass } from './ui';

/** What every step needs to know: who is who, and which roles are staff. */
export default function CampInfo({
  headers,
  people,
  settings,
  onChange,
}: {
  headers: string[];
  people: Person[];
  settings: Settings;
  onChange: (settings: Settings) => void;
}) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const roleValues = settings.roleColumn ? distinctValues(people, settings.roleColumn) : [];
  const staffCount = people.filter((p) => isStaffPerson(p, settings)).length;

  return (
    <Card title="คอลัมน์ในไฟล์" description="บอกโปรแกรมว่าคอลัมน์ไหนคือชื่อ และใครคือสตาฟ">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="คอลัมน์ชื่อ" hint="ชื่อในคอลัมน์นี้ต้องไม่ซ้ำกัน">
          <select className={cx(inputClass, 'w-full')} value={settings.nameColumn} onChange={(e) => set('nameColumn', e.target.value)}>
            {headers.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        </Field>
        <Field label="คอลัมน์บทบาท">
          <select
            className={cx(inputClass, 'w-full')}
            value={settings.roleColumn}
            onChange={(e) => onChange({ ...settings, roleColumn: e.target.value, staffRoles: [] })}
          >
            <option value="">— ไม่มี —</option>
            {headers
              .filter((h) => h !== settings.nameColumn)
              .map((h) => (
                <option key={h}>{h}</option>
              ))}
          </select>
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-medium">บทบาทที่นับเป็นสตาฟ</span>
          <div className="flex flex-wrap gap-2">
            {roleValues.length === 0 && <span className="text-sm text-ink-soft">เลือกคอลัมน์บทบาทก่อน</span>}
            {roleValues.map((v) => (
              <Chip
                key={v}
                on={settings.staffRoles.includes(v)}
                onClick={() =>
                  set(
                    'staffRoles',
                    settings.staffRoles.includes(v) ? settings.staffRoles.filter((r) => r !== v) : [...settings.staffRoles, v],
                  )
                }
              >
                {v}
              </Chip>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge>ทั้งหมด {people.length} คน</Badge>
        <Badge tone="accent">สตาฟ {staffCount}</Badge>
        <Badge>ไม่ใช่สตาฟ {people.length - staffCount}</Badge>
      </div>
    </Card>
  );
}
