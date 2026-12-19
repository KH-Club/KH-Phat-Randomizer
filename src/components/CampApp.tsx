'use client';
/**
 * The whole app. Holds all state and passes it to the steps:
 *   1. UploadStep   – load the people sheet (or the sample) and say which column is what
 *   2. GroupStep    – permanent groups (บ้าน)
 *   3. RotationStep – which project each group visits each day
 *   4. SettingsStep – rules for the night circles
 *   5. ResultStep   – circles per night, edit, export
 *   6. CheckStep    – check a finished result: correct someone's data, see conflicts, pick swaps
 * Steps 2 and 3 are optional. The groups fill the house column, which the circles then mix.
 *
 * Rendered only in the browser (see ClientOnly.tsx), so localStorage can be read directly.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { checkResult, editPerson, listEdits } from '@/lib/check';
import { CAMP_NAME, EXPORT_FILE_NAME, SAMPLE_FILE_NAME } from '@/lib/config';
import {
  emptyGroupSettings,
  emptyRotationSettings,
  emptySettings,
  ensureHouseColumn,
  groupSettingsFor,
  guessHouseColumn,
  guessNameColumn,
  resizeGroupNames,
  rotationSettingsFor,
  settingsForSheet,
} from '@/lib/defaults';
import {
  buildPeople,
  buildSampleWorkbook,
  buildWorkbook,
  circlesFromColumns,
  downloadWorkbook,
  mergeHouseEdits,
  placeMissing,
  planFromSaved,
  readGroupFile,
  readWorkbook,
  rotationFromSaved,
  type LoadedFile,
} from '@/lib/excel';
import {
  applyGroups,
  compileGroupProblem,
  evaluateGroups,
  groupPlanFits,
  importGroups,
  loadGroups,
  locksFollowPlan,
} from '@/lib/groups';
import { recommendLeaders } from '@/lib/leaders';
import { circleLocksFollowPlan, compileProblem } from '@/lib/problem';
import { projectDaysOf } from '@/lib/projectDays';
import { currentTable, evaluateRotation, locksFollowTable } from '@/lib/rotation';
import { SAMPLE_FORBIDDEN, SAMPLE_GROUP_COUNT, SAMPLE_HEADERS, isSampleData, sampleRows } from '@/lib/sample';
import { evaluatePlan } from '@/lib/scoring';
import type { SolveProgress } from '@/lib/solver';
import type { WorkerRequest, WorkerResponse } from '@/lib/solver.worker';
import { clearSession, loadSession, saveSession, type SavedSession } from '@/lib/storage';
import type { GroupPlan, Person, Plan, RotationPlan, Settings } from '@/lib/types';
import CheckStep from './CheckStep';
import GroupStep from './GroupStep';
import ResultStep from './ResultStep';
import RotationStep from './RotationStep';
import SettingsStep from './SettingsStep';
import UploadStep from './UploadStep';
import { Button, cx } from './ui';

type Step = 'upload' | 'groups' | 'rotation' | 'settings' | 'result' | 'check';
type Toast = { tone: 'ok' | 'hard' | 'neutral'; text: string } | null;
type Session = Required<SavedSession>;
/** The result before the first change on the check step: new problems are found by comparing with it. */
type Baseline = Pick<Session, 'rows' | 'plan' | 'groupPlan'>;

const emptySession = (): Session => ({
  headers: [],
  rows: [],
  settings: emptySettings(),
  plan: null,
  group: emptyGroupSettings(),
  groupPlan: null,
  rotation: emptyRotationSettings(),
  rotationPlan: null,
});

/**
 * Everything the app needs for a sheet. `base` holds settings to start from (from the file or
 * the last session); whatever does not fit the sheet is guessed again.
 * `notes` = things in the file the user should know about.
 */
function openSheet(
  file: LoadedFile,
  base: Pick<SavedSession, 'settings' | 'group' | 'rotation'>,
): { session: Session; notes: string[] } {
  const notes: string[] = [];
  const sheet = ensureHouseColumn(file.headers, file.rows);
  const headers = sheet.headers;
  const nameColumn = headers.includes(base.settings.nameColumn) ? base.settings.nameColumn : guessNameColumn(headers);
  let baseGroup = base.group;
  let rows = sheet.rows;
  if (file.groupsTable && file.groupsTable.houses.size > 0) {
    // Names moved in the "สรุปกลุ่ม" sheet in Excel count too. Keep that sheet's group order.
    const houseColumn = baseGroup && headers.includes(baseGroup.houseColumn) ? baseGroup.houseColumn : guessHouseColumn(headers);
    rows = mergeHouseEdits(headers, rows, nameColumn, houseColumn, file.groupsTable, file.exportedHouses);
    baseGroup = { ...(baseGroup ?? emptyGroupSettings()), groupNames: file.groupsTable.groupNames };
  }
  const people = buildPeople(headers, rows, nameColumn);
  let settings = settingsForSheet(headers, people, { ...base.settings, nameColumn });

  // Circles saved by this app, or numbers in "คืนที่ …" columns of a sheet made by hand.
  const nameAt = headers.indexOf(nameColumn);
  const saved = file.saved ?? circlesFromColumns(rows.map((r) => r[nameAt]), file.nightColumns ?? []);
  let plan = saved ? planFromSaved(people, saved) : null;
  if (saved && !plan) notes.push('อ่านวงคุยในไฟล์ไม่ได้ เพราะมีคืนที่ไม่มีใครมีเลขวงเลย');
  if (saved && plan) {
    const names = new Set(people.map((p) => p.name));
    const unknown = [...saved.byName.keys()].filter((name) => !names.has(name));
    if (unknown.length > 0) notes.push(`มีวงคุยของ ${unknown.length} คนที่ไม่อยู่ในรายชื่อ จึงถูกข้าม: ${listNames(unknown)}`);
    const full = placeMissing(people, plan);
    plan = full.plan;
    if (full.placed.length > 0) {
      const where = full.placed.map((p) => `${p.name} (คืนที่ ${p.night + 1} → วง ${p.circle + 1})`);
      notes.push(`ในไฟล์ไม่มีเลขวงของบางคน ใส่ไว้วงที่คนน้อยสุดให้ก่อน: ${listNames(where, 8, 'จุด')}`);
    }
    const circleSize = file.settings ? settings.circleSize : Math.min(...plan.circles.flat().map((c) => c.length));
    settings = settingsForSheet(headers, people, { ...settings, circleSize, nights: plan.circles.length });
    settings.circleLocks = circleLocksFollowPlan(settings.circleLocks, people, plan); // moved in Excel
  }

  const { group, groupPlan } = loadGroups(headers, people, settings, baseGroup, !!file.group);
  const rotation = rotationSettingsFor(headers, people, settings, group, base.rotation);
  const rotationPlan = file.rotationTable ? rotationFromSaved(file.rotationTable, rotation, group.groupNames) : null;
  if (rotationPlan) rotation.locks = locksFollowTable(rotation.locks, rotationPlan);

  return { session: { headers, rows, settings, plan, group, groupPlan, rotation, rotationPlan }, notes };
}

/** Last session from the browser. Sessions saved by an older version are completed with guesses. */
function restoreSession(): Session {
  const saved = loadSession();
  if (!saved || saved.headers.length === 0) return emptySession();
  if (saved.group && saved.rotation) return { ...emptySession(), ...saved, settings: { ...emptySettings(), ...saved.settings } };
  try {
    const { headers, rows, settings } = saved;
    return { ...openSheet({ headers, rows, forbiddenPairs: settings.forbiddenPairs }, { settings }).session, plan: saved.plan };
  } catch {
    return emptySession();
  }
}

/** A plan fits when every night contains every person exactly once. */
function planFits(plan: Plan, n: number): boolean {
  return plan.circles.every((day) => {
    const ids = day.flat().sort((a, b) => a - b);
    return ids.length === n && ids.every((id, i) => id === i);
  });
}

export default function CampApp() {
  const [session, setSession] = useState<Session>(restoreSession);
  const { headers, rows, settings, plan, group, groupPlan, rotation, rotationPlan } = session;
  const [history, setHistory] = useState<Plan[]>([]);
  const [groupHistory, setGroupHistory] = useState<Pick<Session, 'group' | 'groupPlan'>[]>([]);
  const [rotationHistory, setRotationHistory] = useState<Pick<Session, 'rotation' | 'rotationPlan'>[]>([]);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [checkHistory, setCheckHistory] = useState<
    { before: Session; after: Session; baseline: Baseline | null; history: typeof history; groupHistory: typeof groupHistory }[]
  >([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [step, setStep] = useState<Step>(session.plan ? 'result' : session.headers.length ? 'groups' : 'upload');
  const [toast, setToast] = useState<Toast>(null);
  const [running, setRunning] = useState<{ label: string; maxSec: number; progress?: SolveProgress } | null>(null);
  const workerRef = useRef<Worker | null>(null);

  const patch = (changes: Partial<Session>) => setSession((s) => ({ ...s, ...changes }));

  // ---- derived data
  const peopleResult = useMemo((): { people: Person[]; error: string | null } => {
    if (headers.length === 0) return { people: [], error: null };
    try {
      return { people: buildPeople(headers, rows, settings.nameColumn), error: null };
    } catch (e) {
      return { people: [], error: (e as Error).message };
    }
  }, [headers, rows, settings.nameColumn]);
  const people = peopleResult.people;

  const groupProblem = useMemo(() => compileGroupProblem(people, settings, group), [people, settings, group]);
  const validGroupPlan = groupPlan && people.length > 0 && groupPlanFits(groupProblem, groupPlan) ? groupPlan : null;

  /** People with their house filled in from the group step. The circles are made from these. */
  const housed = useMemo(() => applyGroups(people, group, validGroupPlan), [people, group, validGroupPlan]);
  const rotationTable = useMemo(
    () => currentTable(rotation, group.groupNames.length, rotationPlan),
    [rotation, group.groupNames.length, rotationPlan],
  );
  const hasRotation = rotationTable.flat().some(Boolean);
  /** Who is at which project each day, so the circles can bring together people who have not met there. */
  const projectDays = useMemo(
    () => (hasRotation ? projectDaysOf(housed, settings, group, rotation, rotationTable) : null),
    [hasRotation, housed, settings, group, rotation, rotationTable],
  );
  const problem = useMemo(() => compileProblem(housed, settings, projectDays?.where), [housed, settings, projectDays]);
  const validPlan = plan && people.length > 0 && planFits(plan, people.length) ? plan : null;
  const report = useMemo(() => (validPlan ? evaluatePlan(problem, validPlan) : null), [problem, validPlan]);

  const homelessIds = groupProblem.members.filter((id) => !housed[id].attrs[group.houseColumn]);
  const homeless = homelessIds.length;
  const groupNote =
    homeless > 0 ? `ยังมี ${homeless} คนที่ไม่มี${group.houseColumn} วงจะคละ${group.houseColumn}ให้ไม่ครบ ถ้าค่ายมีบ้าน ให้ทำขั้นจัดกลุ่มก่อน` : null;

  // ---- check step
  const checkedNow = useMemo(
    () => checkResult(people, settings, group, validGroupPlan, validPlan),
    [people, settings, group, validGroupPlan, validPlan],
  );
  const checkedBefore = useMemo(
    () =>
      baseline && people.length > 0
        ? checkResult(buildPeople(headers, baseline.rows, settings.nameColumn), settings, group, baseline.groupPlan, baseline.plan)
        : null,
    [baseline, people, headers, settings, group],
  );
  const edits = useMemo(
    () => (baseline ? listEdits(headers, baseline.rows, rows, settings.nameColumn) : []),
    [baseline, headers, rows, settings.nameColumn],
  );
  const rotationIssues =
    step === 'check' && hasRotation ? evaluateRotation(rotation, group.groupNames, rotationTable).issues : [];
  const checkNotes = [
    ...notes,
    ...(!validGroupPlan && homeless > 0 && homeless < groupProblem.members.length
      ? [`ยังไม่ได้ตรวจกลุ่ม เพราะมี ${homeless} คนที่ไม่มี${group.houseColumn}: ${listNames(homelessIds.map((id) => people[id].name))}`]
      : []),
    ...(validPlan && leaderless(validPlan) > 0 ? [`มี ${leaderless(validPlan)} วงที่ยังไม่มีคนนำวง ตั้งได้ในหน้าผลวงคุย`] : []),
  ];

  // ---- autosave
  useEffect(() => {
    saveSession(session);
  }, [session]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  // ---- loading data
  function open(next: Session, notes: string[] = []) {
    setSession(next);
    setNotes(notes);
    setBaseline(null);
    setCheckHistory([]);
    setHistory([]);
    setGroupHistory([]);
    setRotationHistory([]);
  }

  /** `toCheck` = the file holds a finished result: open it on the check step. */
  async function handleFile(file: File, toCheck = false) {
    try {
      const loaded = readWorkbook(await file.arrayBuffer());
      // Keep the current settings for a new list of the same camp, but never those of the sample.
      const current = isSampleData(rows) ? emptySession() : session;
      const { session: next, notes } = openSheet(loaded, {
        settings: { ...current.settings, ...loaded.settings, forbiddenPairs: loaded.forbiddenPairs },
        group: loaded.settings ? loaded.group : current.group,
        rotation: loaded.settings ? loaded.rotation : current.rotation,
      });
      if (toCheck && !next.plan && !next.groupPlan) {
        throw new Error(
          notes[0] ?? `ไฟล์นี้ยังไม่มีผลให้ตรวจ ต้องมีคอลัมน์${next.group.houseColumn}ที่กรอกครบ หรือคอลัมน์ "คืนที่ 1", "คืนที่ 2" ที่ใส่เลขวง`,
        );
      }
      open(next, notes);
      setStep(toCheck ? 'check' : next.plan ? 'result' : next.groupPlan ? 'groups' : 'upload');
      const restored = [next.groupPlan && 'กลุ่ม', next.rotationPlan && 'ตารางเวียนโครง', next.plan && 'วงคุย'].filter(Boolean);
      const names = new Set(buildPeople(next.headers, next.rows, next.settings.nameColumn).map((p) => p.name));
      const unknown = [...(loaded.groupsTable?.houses.keys() ?? [])].filter((name) => !names.has(name));
      setToast({
        tone: unknown.length > 0 || notes.length > 0 ? 'hard' : 'ok',
        text:
          `โหลด ${next.rows.length} คนแล้ว${restored.length > 0 ? ` พร้อม${restored.join(', ')}เดิม แก้ต่อได้เลย` : ''}` +
          (unknown.length > 0 ? ` แต่ชื่อในชีตสรุปกลุ่มไม่ตรงกับรายชื่อ ${unknown.length} ชื่อ: ${listNames(unknown)}` : '') +
          (notes.length > 0 && !toCheck ? ` — ${notes.join(' / ')}` : ''),
      });
    } catch (e) {
      setToast({ tone: 'hard', text: (e as Error).message });
    }
  }

  function handleSample() {
    const { session: next } = openSheet(
      { headers: SAMPLE_HEADERS, rows: sampleRows(), forbiddenPairs: SAMPLE_FORBIDDEN },
      {
        settings: { ...emptySettings(), forbiddenPairs: SAMPLE_FORBIDDEN },
        group: { ...emptyGroupSettings(), groupNames: resizeGroupNames([], SAMPLE_GROUP_COUNT) },
      },
    );
    open(next);
    setToast({ tone: 'ok', text: `โหลดข้อมูลตัวอย่าง ${next.rows.length} คนแล้ว` });
  }

  function reset() {
    cancel();
    clearSession();
    open(emptySession());
    setStep('upload');
  }

  /** Groups made earlier (an exported file, or any file with name + บ้าน), applied to this list. */
  async function handleGroupFile(file: File) {
    try {
      const result = importGroups(people, settings, group, readGroupFile(await file.arrayBuffer()));
      if (result.matched === 0) {
        throw new Error(`ไม่มีชื่อในไฟล์ที่ตรงกับรายชื่อตอนนี้ (${result.unknown.length} ชื่อไม่ตรง: ${listNames(result.unknown)})`);
      }
      if (validGroupPlan) setGroupHistory((h) => [...h.slice(-29), { group, groupPlan: validGroupPlan }]);
      setBaseline(null);
      patch({ group: result.group, groupPlan: result.plan });
      const notes = [
        result.placed.length > 0 && `${result.placed.length} คนไม่มีในไฟล์ ใส่ไว้กลุ่มที่คนน้อยสุดก่อน ลากย้ายได้: ${listNames(result.placed)}`,
        result.unknown.length > 0 && `${result.unknown.length} ชื่อในไฟล์ไม่ตรงกับรายชื่อ: ${listNames(result.unknown)}`,
      ].filter(Boolean);
      setToast({
        tone: notes.length > 0 ? 'hard' : 'ok',
        text: `นำเข้ากลุ่มแล้ว ${result.matched} คน ${result.group.groupNames.length} กลุ่ม${notes.length > 0 ? ` — ${notes.join(' / ')}` : ''}`,
      });
    } catch (e) {
      setToast({ tone: 'hard', text: (e as Error).message });
    }
  }

  /** Who counts as a group member depends on the name and role columns, so follow those changes. */
  function changeSettings(next: Settings) {
    if (next.nameColumn === settings.nameColumn && next.roleColumn === settings.roleColumn) return patch({ settings: next });
    try {
      const renamed = buildPeople(headers, rows, next.nameColumn);
      const full = settingsForSheet(headers, renamed, next);
      patch({
        settings: full,
        group: groupSettingsFor(headers, renamed, full, { ...group, memberRoles: [], spreadRules: [], locks: undefined }),
      });
    } catch {
      patch({ settings: next }); // e.g. duplicate names: the upload step shows the error
    }
  }

  // ---- results, with undo
  /** Save a new plan. Locked people moved by hand keep their lock, in the new circle. */
  function commitPlan(next: Plan, commit = patch) {
    if (validPlan) setHistory((h) => [...h.slice(-29), validPlan]);
    const circleLocks = circleLocksFollowPlan(settings.circleLocks, people, next, validPlan);
    commit({ plan: next, settings: { ...settings, circleLocks } });
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    const circleLocks = validPlan ? circleLocksFollowPlan(settings.circleLocks, people, last, validPlan) : settings.circleLocks;
    patch({ plan: last, settings: { ...settings, circleLocks } });
  }

  function commitGroupPlan(next: GroupPlan, commit = patch) {
    if (validGroupPlan) setGroupHistory((h) => [...h.slice(-29), { group, groupPlan: validGroupPlan }]);
    commit({ groupPlan: next, group: { ...group, locks: locksFollowPlan(group.locks, people, next, validGroupPlan) } });
  }

  /** Undo brings back the result and the locks, not other settings changed in between. */
  function undoGroups() {
    const last = groupHistory[groupHistory.length - 1];
    if (!last) return;
    setGroupHistory((h) => h.slice(0, -1));
    patch({ groupPlan: last.groupPlan, group: { ...group, locks: last.group.locks, groupNames: last.group.groupNames } });
  }

  /** A change made on the check step. The first one sets what later checks are compared with. */
  function commitCheck(changes: Partial<Session>) {
    const next = { ...session, ...changes };
    setCheckHistory((h) => [...h.slice(-29), { before: session, after: next, baseline, history, groupHistory }]);
    if (!baseline) setBaseline({ rows, plan: validPlan, groupPlan: validGroupPlan });
    setSession(next);
  }

  /** Undo on the check step works until something is changed on another step. */
  const lastCheck = checkHistory[checkHistory.length - 1];
  const canUndoCheck = lastCheck?.after === session;

  function undoCheck() {
    if (!canUndoCheck) return;
    setCheckHistory((h) => h.slice(0, -1));
    setSession(lastCheck.before);
    setBaseline(lastCheck.baseline);
    setHistory(lastCheck.history);
    setGroupHistory(lastCheck.groupHistory);
  }

  function commitRotation(next: RotationPlan, locks = rotation.locks) {
    setRotationHistory((h) => [...h.slice(-29), { rotation, rotationPlan }]);
    patch({ rotationPlan: next, rotation: { ...rotation, locks } });
  }

  function undoRotation() {
    const last = rotationHistory[rotationHistory.length - 1];
    if (!last) return;
    setRotationHistory((h) => h.slice(0, -1));
    patch({ rotationPlan: last.rotationPlan, rotation: { ...rotation, locks: last.rotation.locks } });
  }

  // ---- solvers (in a Web Worker)
  function runWorker(request: WorkerRequest, label: string, maxSec: number, onDone: (msg: WorkerResponse) => void) {
    workerRef.current?.terminate();
    const worker = new Worker(new URL('../lib/solver.worker.ts', import.meta.url));
    workerRef.current = worker;
    setRunning({ label, maxSec });
    const finish = () => {
      worker.terminate();
      workerRef.current = null;
      setRunning(null);
    };
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') return setRunning((r) => (r ? { ...r, progress: msg.progress } : r));
      finish();
      if (msg.type === 'error') return setToast({ tone: 'hard', text: `${label}ไม่สำเร็จ: ${msg.message}` });
      onDone(msg);
    };
    worker.onerror = (e) => {
      finish();
      setToast({ tone: 'hard', text: `${label}ไม่สำเร็จ: ${e.message}` });
    };
    worker.postMessage(request);
  }

  function announce(what: string, hardCount: number) {
    setToast(
      hardCount === 0
        ? { tone: 'ok', text: `${what}เสร็จแล้ว ผ่านกฎสำคัญครบทุกข้อ` }
        : { tone: 'hard', text: `${what}เสร็จ แต่ยังมี ${hardCount} จุดที่ผิดกฎสำคัญ ลองแก้เองหรือปรับการตั้งค่า` },
    );
  }

  /** Make the circles. rerollNight = only redo that night and keep the others. */
  function generate(rerollNight?: number) {
    const keep = rerollNight !== undefined ? validPlan : null;
    const fixed = keep?.circles.map((day, d) => (d === rerollNight ? null : day));
    const label = keep ? `สุ่มคืนที่ ${rerollNight! + 1} ใหม่` : 'จัดวง';
    runWorker({ kind: 'circles', people: housed, settings, fixed, where: projectDays?.where }, label, settings.timeLimitSec, (msg) => {
      if (msg.type !== 'circles') return;
      const draft: Plan = { circles: msg.circles, leaders: keep ? keep.leaders : [] };
      const leaders = recommendLeaders(problem, draft, { nights: keep ? [rerollNight!] : undefined });
      const next = { circles: msg.circles, leaders };
      setBaseline(null);
      commitPlan(next);
      setStep('result');
      announce(label, evaluatePlan(problem, next).hardCount);
    });
  }

  function generateGroups() {
    runWorker({ kind: 'groups', people, settings, group }, 'จัดกลุ่ม', settings.timeLimitSec, (msg) => {
      if (msg.type !== 'groups') return;
      setBaseline(null);
      commitGroupPlan(msg.groups);
      announce('จัดกลุ่ม', evaluateGroups(groupProblem, msg.groups).hardCount);
    });
  }

  function generateRotation() {
    const groupCount = group.groupNames.length;
    runWorker({ kind: 'rotation', rotation, groupCount }, 'จัดตารางเวียนโครง', 5, (msg) => {
      if (msg.type !== 'rotation') return;
      commitRotation(msg.table);
      announce('จัดตารางเวียนโครง', evaluateRotation(rotation, group.groupNames, msg.table).hardCount);
    });
  }

  function cancel() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(null);
  }

  function exportExcel() {
    const wb = buildWorkbook(headers, housed, settings, validPlan, {
      group,
      groupPlan: validGroupPlan,
      rotation,
      rotationPlan: hasRotation ? rotationTable : null,
    });
    void download(wb, EXPORT_FILE_NAME, { settings, group, rotation, plan: validPlan });
  }

  async function download(...args: Parameters<typeof downloadWorkbook>) {
    try {
      if (!(await downloadWorkbook(...args))) {
        setToast({ tone: 'neutral', text: 'ดาวน์โหลดแล้ว แต่ใส่สีตารางไม่สำเร็จ ข้อมูลครบและอัปโหลดกลับได้ตามปกติ' });
      }
    } catch (e) {
      setToast({ tone: 'hard', text: `ดาวน์โหลดไม่สำเร็จ: ${(e as Error).message}` });
    }
  }

  const loaded = people.length > 0;
  const steps: { id: Step; label: string; enabled: boolean }[] = [
    { id: 'upload', label: 'รายชื่อ', enabled: true },
    { id: 'groups', label: 'จัดกลุ่ม', enabled: loaded },
    { id: 'rotation', label: 'เวียนโครง', enabled: loaded },
    { id: 'settings', label: 'ตั้งค่าวงคุย', enabled: loaded },
    { id: 'result', label: 'ผลวงคุย', enabled: !!validPlan },
    { id: 'check', label: 'ตรวจผล', enabled: !!validPlan || !!validGroupPlan },
  ];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-lg text-white" aria-hidden>
              ◎
            </div>
            <div className="leading-tight">
              <div className="font-semibold">จัดกลุ่ม จัดวง</div>
              <div className="text-xs text-ink-soft">{CAMP_NAME}</div>
            </div>
          </div>
          <nav className="flex flex-wrap items-center gap-1" aria-label="ขั้นตอน">
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                disabled={!s.enabled}
                aria-current={step === s.id ? 'step' : undefined}
                onClick={() => setStep(s.id)}
                className={cx(
                  'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors disabled:opacity-40',
                  step === s.id ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-soft hover:text-ink',
                )}
              >
                <span
                  className={cx(
                    'grid h-5 w-5 place-items-center rounded-full text-xs',
                    step === s.id ? 'bg-accent text-white' : 'bg-paper text-ink-soft',
                  )}
                >
                  {i + 1}
                </span>
                {s.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto">
            {headers.length > 0 && (
              <Button variant="ghost" size="sm" onClick={reset}>
                เริ่มใหม่
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {step === 'upload' && (
          <UploadStep
            headers={headers}
            people={people}
            settings={settings}
            error={peopleResult.error}
            onFile={(file) => void handleFile(file)}
            onCheckFile={(file) => void handleFile(file, true)}
            onSample={handleSample}
            onDownloadSample={() => void download(buildSampleWorkbook(SAMPLE_HEADERS, sampleRows()), SAMPLE_FILE_NAME)}
            onSettingsChange={changeSettings}
            onGroups={() => setStep('groups')}
            onCircles={() => setStep('settings')}
          />
        )}
        {step === 'groups' && loaded && (
          <GroupStep
            headers={headers}
            people={people}
            settings={settings}
            group={group}
            problem={groupProblem}
            plan={validGroupPlan}
            canUndo={groupHistory.length > 0}
            onGroupChange={(g) => patch({ group: g })}
            onSettingsChange={changeSettings}
            onPlanChange={(next) => commitGroupPlan(next)}
            onUndo={undoGroups}
            onGenerate={generateGroups}
            onImport={handleGroupFile}
            onExport={exportExcel}
            onNext={() => setStep('rotation')}
          />
        )}
        {step === 'rotation' && loaded && (
          <RotationStep
            groupNames={group.groupNames}
            rotation={rotation}
            plan={rotationPlan}
            canUndo={rotationHistory.length > 0}
            onChange={(r) => patch({ rotation: r })}
            onPlanChange={commitRotation}
            onUndo={undoRotation}
            onGenerate={generateRotation}
            onExport={exportExcel}
            onNext={() => setStep('settings')}
          />
        )}
        {step === 'settings' && loaded && (
          <SettingsStep
            people={housed}
            settings={settings}
            note={groupNote}
            projectDays={projectDays}
            emptyRotationCells={rotationTable.flat().filter((id) => id === null).length}
            onRotation={() => setStep('rotation')}
            onChange={changeSettings}
            onGenerate={() => generate()}
            hasPlan={!!validPlan}
            onShowPlan={() => setStep('result')}
          />
        )}
        {step === 'result' && validPlan && report && (
          <ResultStep
            people={housed}
            settings={settings}
            problem={problem}
            plan={validPlan}
            report={report}
            canUndo={history.length > 0}
            onChange={(next) => commitPlan(next)}
            onLocksChange={(circleLocks) => patch({ settings: { ...settings, circleLocks } })}
            onUndo={undo}
            onRegenerate={() => generate()}
            onRerollNight={(d) => generate(d)}
            onExport={exportExcel}
            onEditSettings={() => setStep('settings')}
          />
        )}
        {step === 'check' && (validPlan || validGroupPlan) && (
          <CheckStep
            headers={headers}
            people={people}
            settings={settings}
            group={group}
            groupProblem={groupProblem}
            problem={problem}
            groupPlan={validGroupPlan}
            plan={validPlan}
            now={checkedNow}
            before={checkedBefore}
            edits={edits}
            rotationIssues={rotationIssues}
            notes={checkNotes}
            canUndo={canUndoCheck}
            onEdit={(person, column, value) =>
              commitCheck(editPerson({ headers, rows, settings, group, groupPlan: validGroupPlan }, person, column, value))
            }
            onGroupPlan={(next) => commitGroupPlan(next, commitCheck)}
            onPlan={(next) => commitPlan(next, commitCheck)}
            onUndo={undoCheck}
            onExport={exportExcel}
            onGroups={() => setStep('groups')}
            onRotation={() => setStep('rotation')}
            onCircleRules={() => setStep('settings')}
          />
        )}
      </main>

      {running && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-sm" role="dialog" aria-modal>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-accent border-t-transparent" />
            <div className="font-semibold">กำลัง{running.label}…</div>
            {running.progress && (
              <p className="mt-1 text-sm text-ink-soft">
                รอบที่ {running.progress.round} ·{' '}
                {running.progress.bestHard === 0
                  ? 'ผ่านกฎสำคัญครบแล้ว กำลังเกลาให้คละขึ้น'
                  : `ยังผิดกฎสำคัญ ${running.progress.bestHard} จุด`}
              </p>
            )}
            <p className="mt-1 text-xs text-ink-soft">ใช้เวลาไม่เกิน {running.maxSec} วินาที</p>
            <Button className="mt-5" variant="secondary" onClick={cancel}>
              ยกเลิก
            </Button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4 print:hidden" role="status">
          <div
            className={cx(
              'flex max-w-xl items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg',
              toast.tone === 'ok' && 'bg-ink text-white',
              toast.tone === 'hard' && 'bg-hard text-white',
              toast.tone === 'neutral' && 'bg-white text-ink',
            )}
          >
            <span>{toast.text}</span>
            <button type="button" className="opacity-70 hover:opacity-100" onClick={() => setToast(null)} aria-label="ปิด">
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "ก, ข, ค" or "ก, ข, ค และอีก 4 คน" */
function listNames(names: string[], max = 5, unit = 'คน'): string {
  return names.slice(0, max).join(', ') + (names.length > max ? ` และอีก ${names.length - max} ${unit}` : '');
}

/** Number of circles without a leader, all nights together. */
function leaderless(plan: Plan): number {
  return plan.circles.flatMap((day, d) => day.filter((_, g) => (plan.leaders[d]?.[g] ?? null) === null)).length;
}
