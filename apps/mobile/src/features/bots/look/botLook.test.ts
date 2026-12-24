import type { ProjectAvatar } from "@t3tools/contracts";
import { furLookFor } from "@t3tools/shared/furAvatar";
import { describe, expect, it } from "vite-plus/test";

import { botEdit, editableAvatar, lookOptions } from "./botLook";

const FUR = {
  shape: "round",
  face: "classic",
  extra: "ears",
  coat: "#3062ff",
  accent: "#ffcf33",
} as const;
const STYLED: ProjectAvatar = {
  hue: "sky",
  accessory: "none",
  glow: "mint",
  shape: "round",
  fur: FUR,
};
// Saved before fur: its eyes, accent and body come from the bot's name.
const LEGACY: ProjectAvatar = { hue: "lime", accessory: "crown", glow: "mint" };

describe("botEdit", () => {
  it("has nothing to save until something changes", () => {
    for (const avatar of [STYLED, LEGACY, null]) {
      const bot = { title: "Pip", avatar };
      expect(botEdit(bot, { name: " Pip ", avatar: editableAvatar(avatar, "Pip") })).toBeNull();
    }
  });

  it("saves only the look when only the look changed", () => {
    const avatar = { ...STYLED, fur: { ...FUR, coat: "#ff66ad" } };
    expect(botEdit({ title: "Pip", avatar: STYLED }, { name: "Pip", avatar })).toEqual({ avatar });
  });

  it("keeps a renamed bot's face when its look came from its name", () => {
    for (const avatar of [LEGACY, null]) {
      const before = furLookFor(avatar, "Pip");
      const edit = botEdit(
        { title: "Pip", avatar },
        { name: "Juniper", avatar: editableAvatar(avatar, "Pip") },
      );
      expect(edit?.title).toBe("Juniper");
      expect(furLookFor(edit?.avatar, "Juniper")).toEqual(before);
    }
  });

  it("leaves a saved look out of a rename", () => {
    expect(botEdit({ title: "Pip", avatar: STYLED }, { name: "Juniper", avatar: STYLED })).toEqual({
      title: "Juniper",
    });
  });

  it("ignores an emptied name", () => {
    expect(botEdit({ title: "Pip", avatar: STYLED }, { name: "  ", avatar: STYLED })).toBeNull();
  });
});

describe("lookOptions", () => {
  const stills = (part: "shape" | "face" | "extra", look: typeof FUR | object) =>
    lookOptions(part, { ...FUR, ...look }).map((option) => option.stillKey);

  it("redraws the open tab's stills only when another part of the look changes", () => {
    expect(stills("shape", { shape: "box" })).toEqual(stills("shape", {}));
    expect(stills("shape", { coat: "#ff66ad" })).not.toEqual(stills("shape", {}));
  });

  it("frames the eyes the same whatever the bot wears", () => {
    expect(stills("face", { extra: "wings" })).toEqual(stills("face", {}));
  });
});
