import { DEFAULT_GAMEPAD_BINDINGS, gamepadPressed, gamepadValue, readGamepads, type GamepadBindings } from "./gamepad.js";

export * from "./gamepad.js";
export * from "./gamepad-slots.js";

export interface VehicleInputFrame {
  /** Forward in [0, 1], reverse in [-1, 0]. */
  drive: number;
  /** Left in [-1, 0], right in [0, 1]. */
  steer: number;
  brake: number;
  handbrake: number;
  recover: boolean;
  /** One-shot item activation; optional for backward-compatible recorded input tapes. */
  useItem?: boolean;
}

export const NEUTRAL_VEHICLE_INPUT: Readonly<VehicleInputFrame> = Object.freeze({
  drive: 0,
  steer: 0,
  brake: 0,
  handbrake: 0,
  recover: false,
  useItem: false,
});

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function sanitizeVehicleInput(input: VehicleInputFrame): VehicleInputFrame {
  return {
    drive: clamp(Number.isFinite(input.drive) ? input.drive : 0, -1, 1),
    steer: clamp(Number.isFinite(input.steer) ? input.steer : 0, -1, 1),
    brake: clamp(Number.isFinite(input.brake) ? input.brake : 0, 0, 1),
    handbrake: clamp(Number.isFinite(input.handbrake) ? input.handbrake : 0, 0, 1),
    recover: input.recover,
    useItem: Boolean(input.useItem),
  };
}

function pressed(keys: ReadonlySet<string>, ...codes: string[]): boolean {
  return codes.some((code) => keys.has(code));
}

export interface BrowserVehicleInputOptions {
  gamepadIndex?: number;
  gamepad?: GamepadBindings;
  deadzone?: number;
  keyboard?: VehicleKeyboardBindings;
}

export interface VehicleKeyboardBindings {
  forward: readonly string[];
  reverse: readonly string[];
  left: readonly string[];
  right: readonly string[];
  brake: readonly string[];
  handbrake: readonly string[];
  recover: readonly string[];
  useItem: readonly string[];
}

export const PLAYER_ONE_KEYBOARD_BINDINGS: VehicleKeyboardBindings = Object.freeze({
  forward: ["KeyW"],
  reverse: ["KeyS"],
  left: ["KeyA"],
  right: ["KeyD"],
  brake: ["ShiftLeft"],
  handbrake: ["Space"],
  recover: ["KeyR"],
  useItem: ["KeyE"],
});

export const PLAYER_TWO_KEYBOARD_BINDINGS: VehicleKeyboardBindings = Object.freeze({
  forward: ["ArrowUp"],
  reverse: ["ArrowDown"],
  left: ["ArrowLeft"],
  right: ["ArrowRight"],
  brake: ["ShiftRight"],
  handbrake: ["Enter"],
  recover: ["Backslash"],
  useItem: ["Slash"],
});

export const GAMEPAD_ONLY_KEYBOARD_BINDINGS: VehicleKeyboardBindings = Object.freeze({
  forward: [],
  reverse: [],
  left: [],
  right: [],
  brake: [],
  handbrake: [],
  recover: [],
  useItem: [],
});

export const SINGLE_PLAYER_KEYBOARD_BINDINGS: VehicleKeyboardBindings = Object.freeze({
  forward: [...PLAYER_ONE_KEYBOARD_BINDINGS.forward, ...PLAYER_TWO_KEYBOARD_BINDINGS.forward],
  reverse: [...PLAYER_ONE_KEYBOARD_BINDINGS.reverse, ...PLAYER_TWO_KEYBOARD_BINDINGS.reverse],
  left: [...PLAYER_ONE_KEYBOARD_BINDINGS.left, ...PLAYER_TWO_KEYBOARD_BINDINGS.left],
  right: [...PLAYER_ONE_KEYBOARD_BINDINGS.right, ...PLAYER_TWO_KEYBOARD_BINDINGS.right],
  brake: ["ShiftLeft", "ShiftRight"],
  handbrake: ["Space"],
  recover: ["KeyR"],
  useItem: ["KeyE", "Slash"],
});

/** UI controls retain their native keyboard behavior instead of also driving a car. */
export function isInteractiveKeyboardTarget(target: EventTarget | null): boolean {
  const element = target as Element | null;
  return typeof element?.closest === "function" && element.closest(
    "input, select, textarea, button, summary, a[href], [contenteditable]:not([contenteditable='false'])",
  ) !== null;
}

/** Keyboard and per-player gamepad adapter. It owns no simulation state. */
export class BrowserVehicleInput {
  readonly #target: Window;
  readonly #keys = new Set<string>();
  readonly #gamepadIndex: number;
  readonly #gamepad: GamepadBindings;
  readonly #deadzone: number;
  readonly #keyboard: VehicleKeyboardBindings;
  readonly #onKeyDown: (event: KeyboardEvent) => void;
  readonly #onKeyUp: (event: KeyboardEvent) => void;
  #recoveryLatched = false;
  #useItemLatched = false;
  #gamepadUseWasPressed = false;
  #blockRecovery = false;

  constructor(target: Window = window, options: BrowserVehicleInputOptions = {}) {
    this.#target = target;
    this.#gamepadIndex = options.gamepadIndex ?? 0;
    this.#gamepad = options.gamepad ?? DEFAULT_GAMEPAD_BINDINGS;
    this.#deadzone = options.deadzone ?? 0.12;
    this.#keyboard = options.keyboard ?? SINGLE_PLAYER_KEYBOARD_BINDINGS;
    this.#onKeyDown = (event) => {
      if (isInteractiveKeyboardTarget(event.target)) {
        return;
      }
      if (this.#keyboard.recover.includes(event.code) && !event.repeat) {
        this.#recoveryLatched = true;
      }
      if (this.#keyboard.useItem.includes(event.code) && !event.repeat) {
        this.#useItemLatched = true;
      }
      if (this.#isHandledKey(event.code)) {
        event.preventDefault();
        this.#keys.add(event.code);
      }
    };
    this.#onKeyUp = (event) => {
      this.#keys.delete(event.code);
    };
    target.addEventListener("keydown", this.#onKeyDown);
    target.addEventListener("keyup", this.#onKeyUp);
  }

  /** A button held while connecting or resuming must not spend an item or reset the car. */
  syncGamepadButtons(pad: Gamepad | null): void {
    this.#gamepadUseWasPressed = gamepadPressed(pad, this.#gamepad.useItem, this.#deadzone);
    this.#blockRecovery = gamepadPressed(pad, this.#gamepad.recover, this.#deadzone);
  }

  sample(gamepads: readonly (Gamepad | null)[] = readGamepads() ?? []): VehicleInputFrame {
    const gamepad = gamepads[this.#gamepadIndex] ?? undefined;
    const keyboardDrive = Number(pressed(this.#keys, ...this.#keyboard.forward))
      - Number(pressed(this.#keys, ...this.#keyboard.reverse));
    const keyboardSteer = Number(pressed(this.#keys, ...this.#keyboard.right))
      - Number(pressed(this.#keys, ...this.#keyboard.left));
    const value = (action: keyof GamepadBindings) => gamepadValue(gamepad, this.#gamepad[action], this.#deadzone);
    const padDrive = value("forward") - value("reverse");
    const padSteer = value("right") - value("left");
    const recoveryPressed = gamepadPressed(gamepad, this.#gamepad.recover, this.#deadzone);
    if (!recoveryPressed) this.#blockRecovery = false;
    const recover = this.#recoveryLatched || (recoveryPressed && !this.#blockRecovery);
    const gamepadUsePressed = gamepadPressed(gamepad, this.#gamepad.useItem, this.#deadzone);
    const useItem = this.#useItemLatched || (gamepadUsePressed && !this.#gamepadUseWasPressed);
    this.#gamepadUseWasPressed = gamepadUsePressed;
    this.#recoveryLatched = false;
    this.#useItemLatched = false;
    return sanitizeVehicleInput({
      drive: Math.abs(keyboardDrive) > Math.abs(padDrive) ? keyboardDrive : padDrive,
      steer: Math.abs(keyboardSteer) > Math.abs(padSteer) ? keyboardSteer : padSteer,
      brake: Math.max(
        Number(pressed(this.#keys, ...this.#keyboard.brake)),
        value("brake"),
      ),
      handbrake: Math.max(
        Number(pressed(this.#keys, ...this.#keyboard.handbrake)),
        value("handbrake"),
      ),
      recover,
      useItem,
    });
  }

  dispose(): void {
    this.#target.removeEventListener("keydown", this.#onKeyDown);
    this.#target.removeEventListener("keyup", this.#onKeyUp);
    this.#keys.clear();
  }

  #isHandledKey(code: string): boolean {
    return [
      ...this.#keyboard.forward,
      ...this.#keyboard.reverse,
      ...this.#keyboard.left,
      ...this.#keyboard.right,
      ...this.#keyboard.brake,
      ...this.#keyboard.handbrake,
      ...this.#keyboard.recover,
      ...this.#keyboard.useItem,
    ].includes(code);
  }
}
