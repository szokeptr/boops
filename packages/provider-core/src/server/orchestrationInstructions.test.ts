import { assert, describe, it } from "@effect/vitest";

import { POCKS_BOT_INSTRUCTIONS } from "./orchestrationInstructions.ts";

describe("Pocks bot instructions", () => {
  it("name the home-folder files, routine and helper tools the rest of Boops relies on", () => {
    for (const name of [
      "`PERSONA.md`",
      "`memory/INDEX.md`",
      "`schedule_task`",
      "`delete_scheduled_task`",
      "`threadId`",
      "`request_secret`",
      "`delegate_task` with `mode:'async'`",
    ]) {
      assert.include(POCKS_BOT_INSTRUCTIONS, name);
    }
  });
});
