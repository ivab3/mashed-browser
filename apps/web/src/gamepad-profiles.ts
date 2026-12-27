import { LOCAL_PLAYER_SLOTS } from "@mashed/core";
import {
  DEFAULT_GAMEPAD_BINDINGS,
  isGamepadControl,
  VEHICLE_ACTIONS,
  type GamepadBindings,
  type GamepadControl,
  type VehicleAction,
} from "@mashed/input";

const STORAGE_KEY = "mashed-browser:gamepads:v1";
export const DEFAULT_GAMEPAD_PROFILES = Object.freeze(LOCAL_PLAYER_SLOTS.map(() => DEFAULT_GAMEPAD_BINDINGS));
export type GamepadProfiles = readonly GamepadBindings[];

export function rebindGamepad(
  bindings: GamepadBindings,
  action: VehicleAction,
  control: GamepadControl,
): GamepadBindings {
  const next = { ...bindings };
  const occupied = VEHICLE_ACTIONS.find((other) => bindings[other] === control);
  if (occupied) next[occupied] = bindings[action];
  next[action] = control;
  return Object.freeze(next);
}

function parseProfiles(value: unknown): GamepadProfiles {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2
    || !("version" in value) || value.version !== 1 || !("players" in value)
    || !Array.isArray(value.players) || value.players.length !== LOCAL_PLAYER_SLOTS.length) {
    throw new Error("Unsupported gamepad profile version or player count");
  }
  return Object.freeze(value.players.map((profile: unknown) => {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)
      || Object.keys(profile).length !== VEHICLE_ACTIONS.length
      || !VEHICLE_ACTIONS.every((key) => isGamepadControl((profile as Record<string, unknown>)[key]))
      || new Set(Object.values(profile)).size !== VEHICLE_ACTIONS.length) {
      throw new Error("Invalid or duplicate gamepad control");
    }
    return Object.freeze(profile as GamepadBindings);
  }));
}

export function loadGamepadProfiles(getStorage: () => Pick<Storage, "getItem"> = () => window.localStorage): {
  profiles: GamepadProfiles;
  status: string;
} {
  try {
    const raw = getStorage().getItem(STORAGE_KEY);
    if (raw !== null) return { profiles: parseProfiles(JSON.parse(raw)), status: "Profiles restored locally" };
    return { profiles: DEFAULT_GAMEPAD_PROFILES, status: "Default profiles active" };
  } catch (error) {
    return { profiles: DEFAULT_GAMEPAD_PROFILES, status: `Defaults active · restore unavailable: ${error}` };
  }
}

export function saveGamepadProfiles(
  profiles: GamepadProfiles,
  getStorage: () => Pick<Storage, "setItem"> = () => window.localStorage,
): string {
  try {
    const record = { version: 1, players: profiles };
    parseProfiles(record);
    getStorage().setItem(STORAGE_KEY, JSON.stringify(record));
    return "saved locally";
  } catch (error) {
    return `save unavailable: ${error}`;
  }
}

export function gamepadLabel(control: GamepadControl, standard: boolean): string {
  if (control.startsWith("A")) return `Axis ${control.slice(1, -1)} ${control.endsWith("-") ? "−" : "+"}`;
  const name = standard ? ["A", "B", "X", "Y", "LB", "RB", "LT", "RT"][Number(control.slice(1))] : undefined;
  return name ? `${name} · ${control}` : control;
}
