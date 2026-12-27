export const VEHICLE_ACTIONS = [
  "forward", "reverse", "left", "right", "brake", "handbrake", "recover", "useItem",
] as const;
export type VehicleAction = (typeof VEHICLE_ACTIONS)[number];
export type GamepadControl = `B${number}` | `A${number}${"+" | "-"}`;
export type GamepadBindings = Readonly<Record<VehicleAction, GamepadControl>>;

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = Object.freeze({
  forward: "B7", reverse: "B6", left: "A0-", right: "A0+",
  brake: "B0", handbrake: "B1", recover: "B3", useItem: "B2",
});

export function isGamepadControl(value: unknown): value is GamepadControl {
  return typeof value === "string" && /^(?:B(?:0|[1-9]\d?)|A(?:0|[1-9]\d?)[+-])$/.test(value);
}

export function applyDeadzone(value: number, deadzone = 0.12): number {
  const threshold = Math.min(0.99, Math.max(0, deadzone));
  const magnitude = Math.min(1, Math.abs(value));
  if (magnitude <= threshold) return 0;
  return Math.sign(value) * ((magnitude - threshold) / (1 - threshold));
}

/** Buttons retain trigger travel. Each direction of a centered axis is independently bindable. */
export function gamepadValue(pad: Gamepad | null | undefined, control: GamepadControl, deadzone: number): number {
  if (!pad || pad.connected === false) return 0;
  if (control[0] === "B") {
    const button = pad.buttons[Number(control.slice(1))];
    if (!button || !Number.isFinite(button.value)) return 0;
    return Math.max(0, Math.min(1, button.value));
  }
  const axis = pad.axes[Number(control.slice(1, -1))] ?? 0;
  if (!Number.isFinite(axis)) return 0;
  const directed = control.endsWith("-") ? -axis : axis;
  return directed > 0 ? applyDeadzone(directed, deadzone) : 0;
}

/** Respect the browser's press threshold for buttons and apply a threshold to stick directions. */
export function gamepadPressed(pad: Gamepad | null | undefined, control: GamepadControl, deadzone: number): boolean {
  if (!pad || pad.connected === false) return false;
  return control[0] === "B"
    ? Boolean(pad.buttons[Number(control.slice(1))]?.pressed)
    : gamepadValue(pad, control, deadzone) >= 0.5;
}

/** Ignore controls already down at capture start until they return to rest. */
export class GamepadCapture {
  readonly #held = new Set<GamepadControl>();

  constructor(pad: Gamepad) {
    this.#scan(pad, true);
  }

  poll(pad: Gamepad): GamepadControl | undefined {
    return this.#scan(pad, false);
  }

  #scan(pad: Gamepad, initial: boolean): GamepadControl | undefined {
    const check = (code: GamepadControl, value: number) => {
      if (value < 0.25) this.#held.delete(code);
      else if (initial) this.#held.add(code);
      return value >= 0.65 && !this.#held.has(code);
    };
    for (let i = 0; i < Math.min(pad.buttons.length, 100); i++) {
      const button = pad.buttons[i]!;
      if (check(`B${i}`, button.pressed ? 1 : button.value)) return `B${i}`;
    }
    for (let i = 0; i < Math.min(pad.axes.length, 100); i++) {
      const value = pad.axes[i]!;
      if (check(`A${i}-`, -value)) return `A${i}-`;
      if (check(`A${i}+`, value)) return `A${i}+`;
    }
    return undefined;
  }
}

export function readGamepads(source: Pick<Navigator, "getGamepads"> = navigator): readonly (Gamepad | null)[] | undefined {
  try {
    return source.getGamepads?.();
  } catch {
    // Embedded pages may be denied access by Permissions Policy.
    return undefined;
  }
}
