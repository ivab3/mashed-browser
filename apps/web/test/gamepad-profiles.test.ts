import { describe, expect, it } from "vitest";
import { DEFAULT_GAMEPAD_BINDINGS } from "@mashed/input";
import {
  DEFAULT_GAMEPAD_PROFILES,
  gamepadLabel,
  loadGamepadProfiles,
  rebindGamepad,
  saveGamepadProfiles,
} from "../src/gamepad-profiles.js";

describe("local gamepad profiles", () => {
  it("swaps occupied controls in one profile and restores independent P1–P4 bindings", () => {
    const entries = new Map<string, string>();
    const storage = () => ({
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
    });
    expect(loadGamepadProfiles(storage).profiles).toEqual(DEFAULT_GAMEPAD_PROFILES);
    const profiles = [...DEFAULT_GAMEPAD_PROFILES];
    profiles[2] = rebindGamepad(DEFAULT_GAMEPAD_BINDINGS, "left", "A0+");
    profiles[3] = rebindGamepad(DEFAULT_GAMEPAD_BINDINGS, "forward", "B12");
    expect(profiles[2]).toMatchObject({ left: "A0+", right: "A0-" });
    expect(profiles[0]!.left).toBe("A0-");
    expect(saveGamepadProfiles(profiles, storage)).toBe("saved locally");
    expect([...entries.keys()]).toEqual(["mashed-browser:gamepads:v1"]);
    expect(loadGamepadProfiles(storage).profiles).toEqual(profiles);
  });

  it("rejects malformed, duplicate, noncanonical and out-of-range controls and future formats", () => {
    const valid = { version: 1, players: DEFAULT_GAMEPAD_PROFILES };
    for (const raw of [
      "{", JSON.stringify({ ...valid, version: 2 }), JSON.stringify({ ...valid, extra: true }),
      JSON.stringify({ ...valid, players: [] }),
      ...["B0", "B01", "B-1", "B100", "A1", "A00+", "A-1-", null, 7].map((forward) =>
        JSON.stringify({ version: 1, players: valid.players.map((profile) => ({ ...profile, forward })) })),
    ]) {
      const result = loadGamepadProfiles(() => ({ getItem: () => raw }));
      expect(result.profiles).toBe(DEFAULT_GAMEPAD_PROFILES);
      expect(result.status).toContain("restore unavailable");
    }
  });

  it("contains storage access failures and formats nonstandard pads without Xbox labels", () => {
    const blocked = (): never => { throw new Error("blocked"); };
    expect(loadGamepadProfiles(blocked).profiles).toBe(DEFAULT_GAMEPAD_PROFILES);
    expect(saveGamepadProfiles(DEFAULT_GAMEPAD_PROFILES, blocked)).toContain("blocked");
    expect(gamepadLabel("B7", true)).toBe("RT · B7");
    expect(gamepadLabel("B7", false)).toBe("B7");
    expect(gamepadLabel("A1-", false)).toBe("Axis 1 −");
  });
});
