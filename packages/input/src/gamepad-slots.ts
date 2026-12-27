interface Assignment {
  readonly id: string;
  readonly index: number;
}

export type GamepadList = readonly (Gamepad | null)[];

/** Keep logical players stable across sparse browser indices and fresh Gamepad objects. */
export class GamepadSlots {
  readonly #assignments: (Assignment | undefined)[];
  readonly #pads: (Gamepad | null)[];
  #devices: (string | undefined)[] = [];
  #allowReplacement = false;

  constructor(count: number) {
    this.#assignments = Array(count).fill(undefined);
    this.#pads = Array(count).fill(null);
  }

  get pads(): GamepadList {
    return this.#pads;
  }

  /** Refresh values every frame. Reconcile ownership on device changes or return to the lobby. */
  update(devices: GamepadList, allowReplacement = false): boolean {
    const changed = devices.length !== this.#devices.length || this.#devices.some((id, index) => {
      const pad = devices[index];
      return (pad?.connected ? pad.id : undefined) !== id;
    });
    const reconcile = changed || (allowReplacement && !this.#allowReplacement);
    this.#allowReplacement = allowReplacement;
    if (reconcile) {
      this.#devices = Array.from(devices, (pad) => pad?.connected ? pad.id : undefined);
      const free = new Set<number>();
      this.#devices.forEach((id, index) => {
        if (id !== undefined) free.add(index);
      });
      // Keep every exact match first, especially when several controllers share an id.
      this.#assignments.forEach((owner) => {
        if (owner && this.#devices[owner.index] === owner.id) free.delete(owner.index);
      });
      this.#assignments.forEach((owner, slot) => {
        if (!owner || this.#devices[owner.index] === owner.id) return;
        const index = [...free].find((candidate) => this.#devices[candidate] === owner.id);
        if (index !== undefined) {
          this.#assignments[slot] = { id: owner.id, index };
          free.delete(index);
        }
      });
      // In the lobby, reuse old reservations if otherwise a connected pad would sit idle.
      // During a match (including pause), only an explicit selection may replace a lost pad.
      const empty: number[] = [];
      const reserved: number[] = [];
      this.#assignments.forEach((owner, slot) => {
        if (!owner) empty.push(slot);
        else if (allowReplacement && this.#devices[owner.index] !== owner.id) reserved.push(slot);
      });
      for (const index of free) {
        const vacancies = empty.length ? empty : reserved;
        if (!vacancies.length) break;
        const slot = vacancies.splice(Math.max(0, vacancies.indexOf(index)), 1)[0]!;
        this.#assignments[slot] = { id: this.#devices[index]!, index };
      }
    }
    this.#refresh(devices);
    return reconcile;
  }

  /** Selecting an occupied device exchanges owners, never duplicates input. */
  assign(slot: number, index: number, devices: GamepadList): void {
    const pad = devices[index];
    if (!pad?.connected || slot < 0 || slot >= this.#pads.length) return;
    const previous = this.#pads.findIndex((candidate) => candidate?.index === index);
    if (previous !== -1) this.#assignments[previous] = this.#assignments[slot];
    this.#assignments[slot] = { id: pad.id, index };
    this.#refresh(devices);
  }

  #refresh(devices: GamepadList): void {
    this.#assignments.forEach((owner, slot) => {
      const pad = owner && devices[owner.index];
      this.#pads[slot] = pad?.connected && pad.id === owner?.id ? pad : null;
    });
  }
}
