import type { ProjectAvatar } from "@t3tools/contracts";
import { FUR_EXTRAS, FUR_FACES, FUR_SHAPES, type FurLook } from "@t3tools/contracts";
import { lookFor } from "@t3tools/shared/botAvatar";
import { FUR_OPTION_LABELS, furBakeKey, furLookFor } from "@t3tools/shared/furAvatar";

export type LookPart = "shape" | "face" | "extra";

export interface LookOption {
  /** Names the tile; its picture changes with the rest of the look, its slot does not. */
  readonly slot: string;
  readonly label: string;
  readonly look: FurLook;
  /** The look the tile's still shows. */
  readonly pictured: FurLook;
  readonly stillKey: string;
}

function option(part: LookPart, label: string, look: FurLook): LookOption {
  // Accessories resize the bot, so the eye close-ups leave them off to stay in one frame.
  const pictured: FurLook = part === "face" ? { ...look, extra: "none" } : look;
  return {
    slot: `${part}:${look[part]}`,
    label,
    look,
    pictured,
    stillKey: `${part}:${furBakeKey(pictured)}`,
  };
}

/** Every choice for one part of the bot, each worn with the rest of its current look. */
export function lookOptions(part: LookPart, look: FurLook): ReadonlyArray<LookOption> {
  switch (part) {
    case "shape":
      return FUR_SHAPES.map((shape) =>
        option(part, FUR_OPTION_LABELS.shape[shape], { ...look, shape }),
      );
    case "face":
      return FUR_FACES.map((face) => option(part, FUR_OPTION_LABELS.face[face], { ...look, face }));
    case "extra":
      return FUR_EXTRAS.map((extra) =>
        option(part, FUR_OPTION_LABELS.extra[extra], { ...look, extra }),
      );
  }
}

/** The bot's saved look, spelled out in full so an editor can change one part of it. */
export function editableAvatar(avatar: ProjectAvatar | null, name: string): ProjectAvatar {
  return { ...lookFor(avatar, name), fur: furLookFor(avatar, name) };
}

export interface BotEdit {
  readonly title?: string;
  readonly avatar?: ProjectAvatar;
}

/**
 * What saving the editor changes, or null when nothing did. A look that was never saved derives
 * from the name, so a rename saves the look too and the bot keeps its face.
 */
export function botEdit(
  bot: { readonly title: string; readonly avatar: ProjectAvatar | null },
  draft: { readonly name: string; readonly avatar: ProjectAvatar },
): BotEdit | null {
  const name = draft.name.trim();
  const renamed = name.length > 0 && name !== bot.title;
  const restyled =
    furBakeKey(furLookFor(draft.avatar, bot.title)) !==
    furBakeKey(furLookFor(bot.avatar, bot.title));
  if (!renamed && !restyled) return null;
  return {
    ...(renamed ? { title: name } : {}),
    ...(restyled || bot.avatar?.fur === undefined ? { avatar: draft.avatar } : {}),
  };
}
