import type { CSSProperties } from 'react';

export const SKILL_PALETTE_SLOTS = 12;

// Unified slot assignment across all 39 raw skills and 22 canonical distilled skills (43 total IDs)
// so raw chips and canonical badges always share a consistent palette color.
const SKILL_SLOT_MAP: Record<string, number> = {
  // 22 canonical distilled IDs
  relocate: 0,
  insert_and_seat: 1,
  reorient: 2,
  detach: 3,
  attach: 4,
  screw_closed: 5,
  unscrew: 6,
  fold: 7,
  spread_and_flatten: 8,
  reposition_on_support: 9,
  pick: 10,
  place: 11,
  slide_close: 0,
  press_control: 1,
  open: 2,
  close: 3,
  slide_open: 4,
  turn_control: 5,
  fasten_closure: 6,
  release_partial_support: 7,
  pour: 8,
  stop_pour: 9,

  // 21 additional non-canonical raw skill IDs (total 43 unique IDs)
  relocate_into_container: 8,
  relocate_from_container: 6,
  relocate_and_seat: 7,
  reorient_on_support: 11,
  pick_and_reorient: 6,
  reorient_and_place: 8,
  pick_reorient_and_place: 7,
  lift_tilt_and_place: 10,
  detach_and_relocate: 0,
  detach_and_lift: 9,
  detach_and_place: 11,
  extract: 5,
  relocate_and_attach: 10,
  relocate_and_close: 1,
  place_and_screw: 10,
  relocate_and_screw: 2,
  unscrew_and_remove: 8,
  unscrew_and_place: 11,
  fold_and_compress: 1,
  spread: 9,
  reposition_and_flatten: 3,
};

export function getSkillSlot(skillId: string): number {
  const slot = SKILL_SLOT_MAP[skillId];
  if (slot === undefined) {
    throw new Error(`Unknown PDI skillId "${skillId}"`);
  }
  return slot;
}

export function getSkillColorVar(skillId: string): string {
  return `var(--skill-${getSkillSlot(skillId)})`;
}

export function skillColorStyle(skillId: string): CSSProperties {
  return { '--skill-c': getSkillColorVar(skillId) } as CSSProperties;
}
