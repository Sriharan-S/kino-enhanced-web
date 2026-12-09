// What a viewer shows for an item (spec §17.3, C-17.9): off, a shared file, their own file, or a track in the file
// (C-17.4). Kept in memory per item (alone: per file), never sent. Pure, so it is unit tested.
import type { Cue } from "./subs";

export type SubChoice =
  | { kind: "off" }
  | { kind: "shared"; id: string }
  | { kind: "own"; name: string; cues: Cue[] }
  | { kind: "embedded"; track: number; label: string };

export interface EmbeddedTrack {
  number: number;
  label: string;
  isDefault: boolean;
  forced: boolean;
}

/**
 * The choice in force: the viewer's own for the item, checked against what still exists (a shared file that was
 * unshared, a track the file doesn't have); with none yet, the file's forced or default text track, as libmpv picks
 * on Windows; else off.
 */
export function effectiveSubChoice(
  chosen: SubChoice | undefined,
  sharedIds: readonly string[],
  embedded: readonly EmbeddedTrack[],
): SubChoice {
  if (chosen?.kind === "shared") return sharedIds.includes(chosen.id) ? chosen : { kind: "off" };
  if (chosen?.kind === "embedded") {
    const t = embedded.find((x) => x.number === chosen.track);
    if (t) return chosen;
  } else if (chosen) return chosen;
  const auto = embedded.find((t) => t.forced) ?? embedded.find((t) => t.isDefault);
  return auto ? { kind: "embedded", track: auto.number, label: auto.label } : { kind: "off" };
}

/** The name the timing offset is kept under (C-17.10: per subtitle file; an embedded track counts as its own file). */
export function subOffsetName(choice: SubChoice, sharedName: (id: string) => string | null, videoName: string | null): string | null {
  if (choice.kind === "own") return choice.name;
  if (choice.kind === "shared") return sharedName(choice.id);
  if (choice.kind === "embedded") return videoName ? `${videoName}#${choice.track}` : null;
  return null;
}

/** Choices kept per item: setting one keeps the others (C-17.9). */
export const withChoice = (all: Readonly<Record<string, SubChoice>>, itemId: string, c: SubChoice): Record<string, SubChoice> => ({
  ...all,
  [itemId]: c,
});
