'use client';
import { useRef, useState } from 'react';
import { groupWarnings, type GroupProblem } from '@/lib/groups';
import type { GroupPlan, GroupSettings, Person, Settings } from '@/lib/types';
import GroupResult from './GroupResult';
import GroupSettingsView from './GroupSettingsView';
import { Button, Segmented, Warnings } from './ui';

/** Permanent groups (บ้าน): settings on one tab, the result on the other. */
export default function GroupStep({
  headers,
  people,
  settings,
  group,
  problem,
  plan,
  canUndo,
  onGroupChange,
  onSettingsChange,
  onPlanChange,
  onUndo,
  onGenerate,
  onImport,
  onExport,
  onNext,
}: {
  headers: string[];
  people: Person[];
  settings: Settings;
  group: GroupSettings;
  problem: GroupProblem;
  plan: GroupPlan | null;
  canUndo: boolean;
  onGroupChange: (group: GroupSettings) => void;
  onSettingsChange: (settings: Settings) => void;
  onPlanChange: (plan: GroupPlan) => void;
  onUndo: () => void;
  onGenerate: () => void;
  onImport: (file: File) => void;
  onExport: () => void;
  onNext: () => void;
}) {
  const [viewState, setView] = useState<'settings' | 'result'>('result');
  const fileRef = useRef<HTMLInputElement>(null);
  const view = plan ? viewState : 'settings';

  const warnings = groupWarnings(problem, people);
  if (problem.members.length > 0 && problem.members.every((id) => problem.lock[id] >= 0)) {
    warnings.push('ทุกคนถูกล็อกไว้หมดแล้ว ถ้าอยากให้โปรแกรมจัดใหม่ ให้กดปลดล็อกในหน้าตั้งค่าก่อน');
  }
  const misplaced = (plan ?? []).flatMap((ids, g) => ids.filter((id) => problem.lock[id] >= 0 && problem.lock[id] !== g));
  if (misplaced.length > 0) {
    warnings.push(`มี ${misplaced.length} คนที่เพิ่งล็อกแต่ยังไม่ได้อยู่กลุ่มนั้น กดจัดกลุ่มใหม่เพื่อย้าย`);
  }

  function generate() {
    setView('result');
    onGenerate();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">จัดกลุ่ม (บ้าน)</h1>
          <p className="mt-1 text-sm text-ink-soft">
            กลุ่มถาวรทั้งค่าย คละทักษะ เพศ และคณะให้แต่ละกลุ่มใกล้เคียงกัน ถ้าค่ายมีบ้านอยู่แล้วข้ามขั้นนี้ได้
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plan && (
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'settings', label: 'ตั้งค่า' },
                { value: 'result', label: 'ผล' },
              ]}
            />
          )}
          {view === 'result' && (
            <>
              <Button variant="ghost" onClick={onUndo} disabled={!canUndo}>
                ↶ ย้อนกลับ
              </Button>
              <Button onClick={() => window.print()}>พิมพ์</Button>
              <Button onClick={onExport}>ดาวน์โหลด Excel</Button>
            </>
          )}
          <Button variant="ghost" onClick={() => fileRef.current?.click()} title="ใช้กลุ่มที่จัดไว้แล้ว จากไฟล์ Excel ที่ดาวน์โหลดจากเว็บนี้ หรือไฟล์ที่มีคอลัมน์ชื่อกับบ้าน">
            นำเข้ากลุ่ม
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setView('result');
              onImport(file);
            }}
          />
          <Button variant={view === 'result' ? 'secondary' : 'primary'} onClick={generate} disabled={problem.members.length < 2}>
            {plan ? 'จัดกลุ่มใหม่' : 'เริ่มจัดกลุ่ม'}
          </Button>
          <Button variant={view === 'result' ? 'primary' : 'ghost'} onClick={onNext}>
            เวียนโครง →
          </Button>
        </div>
      </div>

      <Warnings items={warnings} />

      {view === 'result' && plan ? (
        <GroupResult
          people={people}
          settings={settings}
          group={group}
          problem={problem}
          plan={plan}
          onPlanChange={onPlanChange}
          onLocksChange={(locks) => onGroupChange({ ...group, locks })}
        />
      ) : (
        <GroupSettingsView
          headers={headers}
          people={people}
          settings={settings}
          group={group}
          problem={problem}
          onChange={onGroupChange}
          onSettingsChange={onSettingsChange}
        />
      )}
    </div>
  );
}
