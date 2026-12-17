import type { CSSProperties } from 'react';

export const SKILL_PALETTE_SLOTS = 12;

// Deterministic slot assignment across all 39 raw skills & 22 canonical distilled skills.
// Canonical merged families and co-occurring skills within episodes are spread across slots 0..11.
const KNOWN_SKILL_SLOT_MAP: Record<string, number> = {
  // Canonical & raw skills
  relocate: 0,
  relocate_into_container: 8,
  relocate_from_container: 6,

  insert_and_seat: 1,
  relocate_and_seat: 0,

  reorient: 2,
  reorient_on_support: 11,
  pick_and_reorient: 6,
  reorient_and_place: 8,
  pick_reorient_and_place: 7,
  lift_tilt_and_place: 10,

  detach: 3,
  detach_and_relocate: 3,
  detach_and_lift: 9,
  detach_and_place: 11,
  extract: 9,

  pick: 4,
  place: 5,
  reposition_on_support: 9,

  attach: 6,
  relocate_and_attach: 6,
  relocate_and_close: 1,

  screw_closed: 7,
  place_and_screw: 10,
  relocate_and_screw: 2,
  unscrew: 8,
  unscrew_and_remove: 8,
  unscrew_and_place: 11,

  slide_close: 3,
  slide_open: 0,
  open: 5,
  close: 10,
  fasten_closure: 1,

  press_control: 2,
  turn_control: 5,

  fold: 4,
  fold_and_compress: 7,
  spread_and_flatten: 9,
  spread: 9,
  reposition_and_flatten: 11,

  pour: 0,
  stop_pour: 2,
  release_partial_support: 10,
};

const CANONICAL_SKILL_SLOT_MAP: Record<string, number> = {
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
};

function hashSkillSlot(skillId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < skillId.length; i += 1) {
    hash ^= skillId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % SKILL_PALETTE_SLOTS;
}

export function getSkillSlot(skillId: string): number {
  return KNOWN_SKILL_SLOT_MAP[skillId] ?? hashSkillSlot(skillId);
}

export function getCanonicalSkillSlot(canonicalId: string): number {
  return CANONICAL_SKILL_SLOT_MAP[canonicalId] ?? hashSkillSlot(canonicalId);
}

export function getSkillColorVar(skillId: string): string {
  return `var(--skill-${getSkillSlot(skillId)})`;
}

export function getCanonicalSkillColorVar(canonicalId: string): string {
  return `var(--skill-${getCanonicalSkillSlot(canonicalId)})`;
}

export function skillColorStyle(skillId: string): CSSProperties {
  return { '--skill-c': getSkillColorVar(skillId) } as CSSProperties;
}

export function canonicalSkillColorStyle(canonicalId: string): CSSProperties {
  return { '--skill-c': getCanonicalSkillColorVar(canonicalId) } as CSSProperties;
}
