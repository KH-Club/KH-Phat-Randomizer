/** Autosave in the browser (localStorage) so a refresh does not lose work. */
import type { GroupPlan, GroupSettings, Plan, RotationPlan, RotationSettings, Settings } from './types';

const KEY = 'camp-circles:v1';

export interface SavedSession {
  headers: string[];
  rows: string[][];
  settings: Settings;
  plan: Plan | null;
  // Missing in sessions saved before the group and rotation steps existed.
  group?: GroupSettings;
  groupPlan?: GroupPlan | null;
  rotation?: RotationSettings;
  rotationPlan?: RotationPlan | null;
}

export function loadSession(): SavedSession | null {
  try {
    const text = localStorage.getItem(KEY);
    return text ? (JSON.parse(text) as SavedSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: SavedSession) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // storage full or blocked: autosave is a convenience, ignore
  }
}

export function clearSession() {
  localStorage.removeItem(KEY);
}
