/**
 * Made-up sample camp (50 people) used for the "download sample file" button and for tests.
 * All names are invented nicknames.
 *
 * Roles: ชาวค่าย, สตาฟฝ่าย (joins a group like campers), สตาฟโครง (stays at their project).
 * บ้าน is mostly empty because the group step fills it in; two สตาฟฝ่าย are already placed
 * to show that people with a house stay there.
 */

export const SAMPLE_HEADERS = [
  'ชื่อ', 'บทบาท', 'เพศ', 'โครง/ฝ่าย', 'บ้าน', 'โรงเรียน/คณะ', 'ชั้นปี', 'ค่ายใหม่/เก่า',
  'ทักษะการทำอาหาร', 'ทักษะงานช่าง',
];

export const SAMPLE_GROUP_COUNT = 5;
export const SAMPLE_FORBIDDEN: [string, string][] = [['น้องมิ้นท์', 'น้องต้น']];

const NICKNAMES = [
  'มิ้นท์', 'ต้น', 'แพรว', 'บอส', 'ฟ้า', 'เจมส์', 'ปลา', 'อาร์ม', 'ขิม', 'ภูมิ',
  'ใบเตย', 'กัปตัน', 'น้ำหวาน', 'ปอนด์', 'แป้ง', 'ไนซ์', 'ออม', 'เต้', 'ข้าวหอม', 'ภีม',
  'มายด์', 'เก่ง', 'จูน', 'ตาล', 'เฟิร์น', 'กาย', 'ปิ่น', 'นนท์', 'ไข่มุก', 'ฟลุ๊ค',
  'แตงโม', 'โอ๊ต', 'พลอย', 'บีม', 'ส้ม', 'ก้อง', 'เมย์', 'ปัณณ์', 'ใบบัว', 'ซัน',
  'น้ำฝน', 'ต่อ', 'ข้าวฟ่าง', 'เอิร์ธ', 'มุก', 'ณัฐ', 'ปุยฝ้าย', 'วิว', 'อิ่ม', 'ธันวา',
];
const FACULTIES = ['วิศวะ', 'อักษร', 'วิทยา', 'แพทย์', 'บัญชี', 'ครุ'];
const PROJECTS = ['โครงสวัสดิการ', 'โครงก่อสร้าง', 'โครงวิชาการ', 'โครงสันทนาการ', 'โครงพยาบาล'];
const DEPARTMENTS = ['ฝ่ายพี่บ้าน', 'ฝ่ายทะเบียน'];
const SKILLS = ['ไม่ได้เลย', 'นิดหน่อย', 'พอได้', 'เก่ง'];
const COOKING = [0, 2, 1, 3, 1, 0, 2, 1, 0, 2, 3, 1, 0];
const BUILDING = [1, 0, 3, 2, 1, 0, 0, 1, 2, 3, 0];
const PLACED: Record<number, string> = { 30: 'บ้าน 1', 31: 'บ้าน 2' };

export function sampleRows(): string[][] {
  return NICKNAMES.map((nick, i) => {
    const camper = i < 30;
    const joinsGroup = i < 40;
    return [
      `${camper ? 'น้อง' : 'พี่'}${nick}`,
      camper ? 'ชาวค่าย' : joinsGroup ? 'สตาฟฝ่าย' : 'สตาฟโครง',
      i % 2 === 0 ? 'หญิง' : 'ชาย',
      camper ? '' : joinsGroup ? DEPARTMENTS[i % 2] : PROJECTS[i % 5],
      PLACED[i] ?? '',
      FACULTIES[(i * 5 + Math.floor(i / 6)) % 6],
      `ปี ${camper ? 1 + (i % 2) : 2 + (i % 3)}`,
      i % 3 === 0 ? 'เก่า' : 'ใหม่',
      SKILLS[COOKING[i % COOKING.length]],
      SKILLS[BUILDING[i % BUILDING.length]],
    ];
  });
}

/** True when these rows are the sample people, so a real file never inherits the sample's settings. */
export function isSampleData(rows: string[][]): boolean {
  const names = (list: string[][]) => list.map((r) => r[0]).join('|');
  return names(rows) === names(sampleRows());
}
