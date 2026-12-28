import {
  AVATAR_CANVAS,
  avatarColors,
  type AvatarShape,
  avatarShapes,
} from "@t3tools/client-runtime/bot-avatar";
import type { FurBakeSource, FurPosters } from "@t3tools/client-runtime/fur-poster-cache";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, type ProjectAvatar } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { lookFor } from "@t3tools/shared/botAvatar";
import { furBakeKey, furLookFor } from "@t3tools/shared/furAvatar";

/** Pixels square: the size of a fur poster, and past the 360 Apple asks for in the share sheet. */
export const BOT_AVATAR_IMAGE_SIZE = 384;

function shapeElement(shape: AvatarShape): string {
  switch (shape.kind) {
    case "rect":
      return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" rx="${shape.r}" fill="${shape.fill}"${shape.opacity === undefined ? "" : ` opacity="${shape.opacity}"`}/>`;
    case "circle":
      return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${shape.fill}"/>`;
    case "path":
      return [
        `<path d="${shape.d}" fill="${shape.fill ?? "none"}"`,
        shape.stroke ? ` stroke="${shape.stroke}" stroke-linejoin="round"` : "",
        shape.strokeWidth === undefined ? "" : ` stroke-width="${shape.strokeWidth}"`,
        shape.linecap ? ` stroke-linecap="${shape.linecap}"` : "",
        shape.opacity === undefined ? "" : ` opacity="${shape.opacity}"`,
        shape.transform ? ` transform="${shape.transform}"` : "",
        "/>",
      ].join("");
  }
}

function avatarBackground(avatar: ProjectAvatar | null, name: string): string {
  return avatarColors(lookFor(avatar, name)).light;
}

/**
 * The bot's idle face on a pale disc of its hue, like a contact photo. iOS crops the sender
 * image to a circle, so the blob is inset to keep its ears and hats inside it.
 */
function botAvatarSvg(avatar: ProjectAvatar | null, name: string): string {
  const look = lookFor(avatar, name);
  const half = AVATAR_CANVAS / 2;
  const shapes = avatarShapes(look, "idle", BOT_AVATAR_IMAGE_SIZE).map(shapeElement).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BOT_AVATAR_IMAGE_SIZE}" height="${BOT_AVATAR_IMAGE_SIZE}" viewBox="0 0 ${AVATAR_CANVAS} ${AVATAR_CANVAS}">`,
    `<rect width="${AVATAR_CANVAS}" height="${AVATAR_CANVAS}" fill="${avatarColors(look).light}"/>`,
    `<g transform="translate(${half} ${half + 2}) scale(0.78) translate(${-half} ${-half})">${shapes}</g>`,
    "</svg>",
  ].join("");
}

/**
 * The App Group file the Notification Service Extension shows as the bot's face. Keep in sync
 * with `avatarFileName` in plugins/notification-service/NotificationService.swift.
 */
export function botAvatarFileName(environmentId: string, projectId: string): string {
  const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_");
  return `${safe(environmentId)}--${safe(projectId)}.png`;
}

/** FNV-1a, enough to tell whether a bot's drawing changed since it was last written. */
function botAvatarSignature(drawing: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < drawing.length; i++) {
    hash ^= drawing.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** The PNGs already written, by file name. */
export const BotAvatarManifest = Schema.Record(
  Schema.String,
  Schema.Struct({ signature: Schema.String, environmentId: EnvironmentId }),
);
export type BotAvatarManifest = typeof BotAvatarManifest.Type;

/** The fur poster saved on this phone, else the server's, else the drawn blob on its own disc. */
export type BotAvatarDrawing =
  | { readonly _tag: "saved"; readonly uri: string }
  | {
      readonly _tag: "poster";
      readonly environmentId: EnvironmentId;
      readonly attachmentId: string;
    }
  | { readonly _tag: "svg"; readonly svg: string };

interface BotAvatarWrite {
  readonly fileName: string;
  readonly environmentId: EnvironmentId;
  readonly signature: string;
  readonly drawing: BotAvatarDrawing;
  /** The pale disc behind a poster, whose surround is transparent. */
  readonly background: string;
}

function botAvatarDrawing(
  avatar: ProjectAvatar | null,
  name: string,
  posters: FurPosters,
  bakes: ReadonlyMap<string, FurBakeSource>,
): { readonly drawing: BotAvatarDrawing; readonly signature: string; readonly fur: string } {
  const key = furBakeKey(furLookFor(avatar, name));
  // Both show the same picture, so one landing after the other rewrites nothing.
  const signature = botAvatarSignature(`fur-disc:${key}:${avatarBackground(avatar, name)}`);
  const saved = posters.get(key);
  if (saved !== undefined)
    return { drawing: { _tag: "saved", uri: saved.large }, signature, fur: signature };
  const fur = bakes.get(key);
  if (fur !== undefined) {
    const { environmentId, bake } = fur;
    return {
      drawing: { _tag: "poster", environmentId, attachmentId: bake.poster.large },
      signature,
      fur: signature,
    };
  }
  const svg = botAvatarSvg(avatar, name);
  return { drawing: { _tag: "svg", svg }, signature: botAvatarSignature(svg), fur: signature };
}

/**
 * Which faces to draw and which files to delete. A file goes once its bot is archived, or is
 * missing from an environment whose shell is live; a cached or offline shell proves nothing.
 */
export function planBotAvatarExport(input: {
  readonly projects: ReadonlyArray<
    Pick<
      EnvironmentProject,
      "environmentId" | "id" | "title" | "avatar" | "archivedAt" | "isScratch"
    >
  >;
  readonly manifest: BotAvatarManifest;
  /** By look key, as `bakes`; a bot whose look is in either is exported in fur. */
  readonly posters: FurPosters;
  readonly bakes: ReadonlyMap<string, FurBakeSource>;
  readonly exists: (fileName: string) => boolean;
  readonly isLive: (environmentId: EnvironmentId) => boolean;
}): { readonly write: ReadonlyArray<BotAvatarWrite>; readonly remove: ReadonlyArray<string> } {
  const wanted = new Set<string>();
  const archived = new Set<string>();
  const write: BotAvatarWrite[] = [];
  for (const project of input.projects) {
    const fileName = botAvatarFileName(project.environmentId, project.id);
    if (project.archivedAt != null || project.isScratch) {
      archived.add(fileName);
      continue;
    }
    wanted.add(fileName);
    const { drawing, signature, fur } = botAvatarDrawing(
      project.avatar ?? null,
      project.title,
      input.posters,
      input.bakes,
    );
    const written = input.exists(fileName) ? input.manifest[fileName]?.signature : undefined;
    // A file already wearing this look's fur stays while its poster is out of reach.
    if (written === signature || written === fur) continue;
    write.push({
      fileName,
      environmentId: project.environmentId,
      signature,
      drawing,
      background: avatarBackground(project.avatar ?? null, project.title),
    });
  }
  const remove = Object.entries(input.manifest).flatMap(([fileName, entry]) =>
    !wanted.has(fileName) && (archived.has(fileName) || input.isLive(entry.environmentId))
      ? [fileName]
      : [],
  );
  return { write, remove };
}
