'use client';
import { useRef, useState } from 'react';
import type { Person, Settings } from '@/lib/types';
import CampInfo from './CampInfo';
import { Button, Card, cx } from './ui';

export default function UploadStep({
  headers,
  people,
  settings,
  error,
  onFile,
  onCheckFile,
  onSample,
  onDownloadSample,
  onSettingsChange,
  onGroups,
  onCircles,
}: {
  headers: string[];
  people: Person[];
  settings: Settings;
  error: string | null;
  onFile: (file: File) => void;
  /** A file that already holds a finished result, to check it. */
  onCheckFile: (file: File) => void;
  onSample: () => void;
  onDownloadSample: () => void;
  onSettingsChange: (settings: Settings) => void;
  onGroups: () => void;
  onCircles: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const checkRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function pick(files: FileList | null) {
    const file = files?.[0];
    if (file) onFile(file);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">จัดกลุ่มและวงคุยของค่าย</h1>
          <p className="mt-2 max-w-xl text-ink-soft">
            อัปโหลดรายชื่อครั้งเดียว ใช้ได้ทั้งจัดกลุ่ม (บ้าน) ที่อยู่ด้วยกันทั้งค่าย ทำตารางเวียนโครง
            และจัดวง deep talk ประจำคืน ทำเฉพาะขั้นที่ค่ายใช้ก็ได้
          </p>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files);
          }}
          className={cx(
            'grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-colors',
            dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-white hover:border-accent',
          )}
        >
          <div>
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-accent-soft text-2xl text-accent">
              ⤓
            </div>
            <div className="font-medium">ลากไฟล์ Excel มาวาง หรือคลิกเพื่อเลือกไฟล์</div>
            <div className="mt-1 text-sm text-ink-soft">.xlsx — ใช้ไฟล์ผลลัพธ์เดิมของโปรแกรมนี้ก็ได้ จะกลับมาแก้ต่อได้</div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <Button onClick={() => checkRef.current?.click()} title="ไฟล์ที่ดาวน์โหลดจากเว็บนี้ หรือไฟล์ที่จัดเองและมีคอลัมน์บ้านหรือเลขวง">
            ตรวจไฟล์ที่จัดเสร็จแล้ว
          </Button>
          <input
            ref={checkRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onCheckFile(file);
            }}
          />
          <Button onClick={onSample}>ลองด้วยข้อมูลตัวอย่าง</Button>
          <Button variant="ghost" onClick={onDownloadSample}>
            ดาวน์โหลดไฟล์ตัวอย่าง
          </Button>
        </div>
      </div>

      <Card title="ไฟล์รายชื่อต้องเป็นแบบไหน">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-soft">
          <li>
            ชีตชื่อ <b className="text-ink">รายชื่อ</b> (หรือชีตแรกของไฟล์) แถวแรกเป็น<b className="text-ink">หัวคอลัมน์</b>{' '}
            หนึ่งแถวต่อหนึ่งคน
          </li>
          <li>
            คอลัมน์ตั้งชื่ออะไรก็ได้ เช่น ชื่อ, บทบาท, เพศ, บ้าน, โรงเรียน — ไปเลือกในหน้าตั้งค่าว่าจะให้คละคอลัมน์ไหน
          </li>
          <li>
            ควรมีคอลัมน์ <b className="text-ink">บทบาท</b> เช่น <b className="text-ink">ชาวค่าย</b>,{' '}
            <b className="text-ink">สตาฟฝ่าย</b>, <b className="text-ink">สตาฟโครง</b> (ตอนจัดวงกลางคืน สตาฟทุกแบบนับเป็นสตาฟเหมือนกัน)
          </li>
          <li>
            ถ้าจะจัดกลุ่ม ให้มีคอลัมน์ทักษะ เช่น <b className="text-ink">ทักษะการทำอาหาร</b>,{' '}
            <b className="text-ink">ทักษะงานช่าง</b> ใส่เป็นข้อความได้ เช่น ไม่ได้เลย / พอได้ / เก่ง
          </li>
          <li>
            คอลัมน์ <b className="text-ink">บ้าน</b> เว้นว่างไว้ให้โปรแกรมเติมได้ ใครมีบ้านอยู่แล้วจะอยู่บ้านเดิม
          </li>
          <li>
            จัดวงเองมาแล้วอยากให้ตรวจ: ใส่เลขวงในคอลัมน์ <b className="text-ink">คืนที่ 1</b>, <b className="text-ink">คืนที่ 2</b>, …
            แล้วกด &quot;ตรวจไฟล์ที่จัดเสร็จแล้ว&quot;
          </li>
          <li>ช่องว่างไม่นับว่า &quot;ซ้ำกัน&quot; เช่น สตาฟที่ไม่มีบ้าน</li>
          <li>
            คู่ที่ไม่ควรอยู่ด้วยกัน ใส่ในชีต <b className="text-ink">คู่ต้องห้าม</b> (แถวละคู่) หรือเพิ่มในหน้าตั้งค่า
          </li>
          <li>ชื่อห้ามซ้ำกัน</li>
        </ol>
      </Card>

      {error && (
        <div className="rounded-xl border border-hard/30 bg-hard-soft px-4 py-3 text-sm text-hard lg:col-span-2">{error}</div>
      )}

      {headers.length > 0 && (
        <div className="lg:col-span-2">
          <CampInfo headers={headers} people={people} settings={settings} onChange={onSettingsChange} />
        </div>
      )}

      {people.length > 0 && (
        <Card
          className="lg:col-span-2"
          title={`รายชื่อที่โหลดไว้ ${people.length} คน`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button onClick={onCircles}>ข้ามไปจัดวงคุย</Button>
              <Button variant="primary" onClick={onGroups}>
                จัดกลุ่ม →
              </Button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-ink-soft">
                  {headers.map((h) => (
                    <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.slice(0, 8).map((p) => (
                  <tr key={p.id} className="border-b border-line/60 last:border-0">
                    {headers.map((h) => (
                      <td key={h} className="px-3 py-2 whitespace-nowrap">
                        {p.attrs[h] || <span className="text-line-strong">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {people.length > 8 && <p className="mt-3 text-xs text-ink-soft">…และอีก {people.length - 8} คน</p>}
        </Card>
      )}
    </div>
  );
}
