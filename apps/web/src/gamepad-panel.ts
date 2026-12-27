import { LOCAL_PLAYER_SLOTS, type RuntimeState } from "@mashed/core";
import {
  DEFAULT_GAMEPAD_BINDINGS,
  GamepadCapture,
  GamepadSlots,
  readGamepads,
  VEHICLE_ACTIONS,
  type GamepadBindings,
  type GamepadList,
  type VehicleAction,
} from "@mashed/input";
import {
  DEFAULT_GAMEPAD_PROFILES,
  gamepadLabel,
  loadGamepadProfiles,
  rebindGamepad,
  saveGamepadProfiles,
  type GamepadProfiles,
} from "./gamepad-profiles.js";

interface PanelOptions {
  labels: Readonly<Record<VehicleAction, string>>;
  onCapture: () => void;
  onProfilesChanged: () => void;
  onConnection: (slot: number, pad: Gamepad | null, lost: boolean) => void;
}

export class GamepadPanel {
  readonly #panel = document.querySelector<HTMLDetailsElement>("#gamepad-panel")!;
  readonly #device = this.#panel.querySelector<HTMLSelectElement>("#gamepad-device")!;
  readonly #reset = this.#panel.querySelector<HTMLButtonElement>("#gamepad-reset")!;
  readonly #status = this.#panel.querySelector<HTMLElement>("#gamepad-status")!;
  readonly #connection = this.#panel.querySelector<HTMLElement>("#gamepad-connection")!;
  readonly #count = this.#panel.querySelector<HTMLElement>("#gamepad-count")!;
  readonly #players: HTMLButtonElement[] = [];
  readonly #actions = new Map<VehicleAction, HTMLButtonElement>();
  readonly #slots = new GamepadSlots(LOCAL_PLAYER_SLOTS.length);
  readonly #options: PanelOptions;
  #profiles: GamepadProfiles;
  #devices: GamepadList = [];
  #previous: GamepadList = [];
  #available = false;
  #selected = 0;
  #state: RuntimeState = "boot";
  #capture: { action: VehicleAction; reader: GamepadCapture } | undefined;

  constructor(options: PanelOptions) {
    this.#options = options;
    const loaded = loadGamepadProfiles();
    this.#profiles = loaded.profiles;
    this.#status.textContent = loaded.status;
    for (const [slot, player] of LOCAL_PLAYER_SLOTS.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = player.label;
      button.addEventListener("click", () => {
        this.cancel();
        this.#selected = slot;
        this.#render();
      });
      this.#players.push(button);
      this.#panel.querySelector("#gamepad-players")!.append(button);
    }
    for (const action of VEHICLE_ACTIONS) {
      const label = document.createElement("label");
      const title = document.createElement("span");
      title.textContent = options.labels[action];
      const button = document.createElement("button");
      button.type = "button";
      button.dataset["gamepadAction"] = action;
      button.addEventListener("click", () => {
        const pad = this.pads[this.#selected];
        if (!pad || button.disabled) return;
        if (this.#capture?.action === action) {
          this.cancel();
          return;
        }
        options.onCapture();
        this.#capture = { action, reader: new GamepadCapture(pad) };
        this.#render();
      });
      this.#actions.set(action, button);
      label.append(title, button);
      this.#panel.querySelector("#gamepad-actions")!.append(label);
    }
    this.#device.addEventListener("change", () => {
      if (this.#device.disabled || !this.#device.value) return;
      const index = Number(this.#device.value);
      this.cancel();
      this.#slots.assign(this.#selected, index, this.#devices);
      this.#notifyConnections(true);
    });
    this.#reset.addEventListener("click", () => this.#saveSelected(DEFAULT_GAMEPAD_BINDINGS, "Profile reset"));
    this.#panel.addEventListener("toggle", () => {
      if (!this.#panel.open) this.cancel();
    });
    this.#render();
  }

  get pads(): GamepadList {
    return this.#slots.pads;
  }

  get profiles(): GamepadProfiles {
    return this.#profiles;
  }

  setState(state: RuntimeState): void {
    this.#state = state;
    if (state !== "menu" && state !== "results") this.cancel();
    this.#render();
  }

  reset(): void {
    this.#save(DEFAULT_GAMEPAD_PROFILES, "All profiles reset");
  }

  cancel(): boolean {
    if (!this.#capture) return false;
    this.#capture = undefined;
    this.#status.textContent = "Binding change cancelled";
    this.#render();
    return true;
  }

  // Also poll in menus and while paused, when the physics clock is stopped.
  poll(disconnectedIndex?: number): GamepadList {
    const devices = readGamepads();
    const available = devices !== undefined;
    this.#devices = devices ?? [];
    if (disconnectedIndex !== undefined) {
      this.#devices = this.#devices.map((pad) => pad?.index === disconnectedIndex ? null : pad);
    }
    const inLobby = this.#state === "menu" || this.#state === "results";
    if (this.#slots.update(this.#devices, inLobby) || available !== this.#available) {
      this.#available = available;
      this.#notifyConnections();
    }
    const pad = this.pads[this.#selected];
    if (this.#capture && pad && this.#panel.open) {
      const { action, reader } = this.#capture;
      const code = reader.poll(pad);
      if (code) {
        const current = this.#profiles[this.#selected]!;
        const occupied = VEHICLE_ACTIONS.find((other) => other !== action && current[other] === code);
        const message = occupied
          ? `Swapped ${this.#options.labels[action]} and ${this.#options.labels[occupied]}`
          : `${this.#options.labels[action]} uses ${gamepadLabel(code, pad.mapping === "standard")}`;
        this.#saveSelected(rebindGamepad(current, action, code), message);
      }
    }
    return this.pads;
  }

  #notifyConnections(manual = false): void {
    this.pads.forEach((pad, slot) => {
      const before = this.#previous[slot];
      if (before?.id === pad?.id && before?.index === pad?.index) return;
      if (slot === this.#selected) this.cancel();
      this.#options.onConnection(slot, pad, Boolean(before) && (!manual || !pad));
    });
    this.#previous = this.pads.slice();
    this.#render();
  }

  #saveSelected(bindings: GamepadBindings, message: string): void {
    const profiles = [...this.#profiles];
    profiles[this.#selected] = bindings;
    this.#save(profiles, `P${this.#selected + 1} · ${message}`);
  }

  #save(profiles: GamepadProfiles, message: string): void {
    this.#capture = undefined;
    this.#profiles = profiles;
    this.#status.textContent = `${message} · ${saveGamepadProfiles(profiles)}`;
    this.#render();
    this.#options.onProfilesChanged();
  }

  #render(): void {
    const selected = this.pads[this.#selected];
    const player = LOCAL_PLAYER_SLOTS[this.#selected]!.label;
    const locked = this.#state !== "menu" && this.#state !== "results";
    this.#players.forEach((button, slot) => {
      const connected = Boolean(this.pads[slot]);
      button.dataset["connected"] = String(connected);
      button.setAttribute("aria-pressed", String(slot === this.#selected));
      button.setAttribute("aria-label", `P${slot + 1} · ${connected ? "connected" : "disconnected"}`);
    });
    const connected = this.#devices.filter((pad): pad is Gamepad => Boolean(pad?.connected));
    this.#count.textContent = this.#available ? `${connected.length} connected` : "Unavailable";
    this.#device.replaceChildren();
    if (!selected) this.#device.add(new Option("No gamepad", ""));
    for (const pad of connected) {
      const owner = this.pads.findIndex((other) => other?.index === pad.index);
      const prefix = owner === -1 ? "Free" : `P${owner + 1}`;
      this.#device.add(new Option(`${prefix} · #${pad.index + 1} ${pad.id}`, String(pad.index)));
    }
    this.#device.value = selected ? String(selected.index) : "";
    this.#device.disabled = (locked && this.#state !== "paused") || !connected.length;
    this.#connection.textContent = !this.#available ? "Gamepad API unavailable. Keyboard controls still work."
      : !selected ? `${player} disconnected. Press a button to connect or select a device above.`
      : this.#capture ? "Press a button or move a stick. Escape cancels."
      : locked ? "Edit bindings from the menu or results."
      : "Choose an action. Using an assigned control swaps the two actions.";
    this.#reset.textContent = `Reset ${player} bindings`;
    this.#reset.disabled = locked;
    for (const [action, button] of this.#actions) {
      const capturing = this.#capture?.action === action;
      const code = this.#profiles[this.#selected]![action];
      button.textContent = capturing ? "Listening…" : gamepadLabel(code, !selected || selected.mapping === "standard");
      button.disabled = locked || !selected;
      button.dataset["capturing"] = String(capturing);
      button.setAttribute("aria-label", `${player} ${this.#options.labels[action]} · ${button.textContent}`);
    }
  }
}
