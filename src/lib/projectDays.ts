/**
 * Who has been with whom at the projects (โครง) during the day, read from the rotation table.
 * The night circles use it to bring together people who have not met there (settings.metAtProject).
 */
import { isGroupMember } from './groups';
import type { Whereabouts } from './problem';
import type { GroupSettings, Person, RotationPlan, RotationSettings, Settings } from './types';

export interface ProjectDays {
  where: Whereabouts;
  /** People placed by the table of their group. */
  byGroup: number;
  /** People who stay at one project every day (สตาฟโครง), found by the project's name in their row. */
  byProject: number;
}

/**
 * `people` = with their house filled in (see applyGroups). Group members go where their group goes.
 * Everyone else stays at the project named in any column of their row, on the days it is open.
 */
export function projectDaysOf(
  people: Person[],
  settings: Settings,
  group: GroupSettings,
  rotation: RotationSettings,
  table: RotationPlan,
): ProjectDays {
  const projectByName = new Map(rotation.projects.map((p) => [p.name.trim(), p]));
  projectByName.delete('');
  const groupIndex = new Map(group.groupNames.map((name, g) => [name.trim(), g]));
  let byGroup = 0;
  let byProject = 0;
  const where = people.map((person): (string | null)[] => {
    if (isGroupMember(person, settings, group)) {
      const g = groupIndex.get((person.attrs[group.houseColumn] ?? '').trim());
      if (g === undefined) return table.map(() => null);
      byGroup++;
      return table.map((day) => day[g] ?? null);
    }
    const own = Object.entries(person.attrs)
      .filter(([column]) => column !== settings.nameColumn)
      .map(([, value]) => projectByName.get(value.trim()))
      .find(Boolean);
    if (!own) return table.map(() => null);
    byProject++;
    return table.map((_, d) => (own.closedDays.includes(d) ? null : own.id));
  });
  return { where, byGroup, byProject };
}
