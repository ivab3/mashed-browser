import { describe, expect, it } from "vitest";
import {
  BrowserVehicleInput,
  GamepadCapture,
  GamepadSlots,
  NEUTRAL_VEHICLE_INPUT,
  readGamepads,
} from "../src/index.js";

function pad(index: number, id = "One", values: Record<number, number> = {}, axes = [0]): Gamepad {
  return {
    id, index, connected: true, axes,
    buttons: Array.from({ length: 16 }, (_, button) => {
      const value = values[button] ?? 0;
      return { pressed: value >= 0.5, touched: value > 0, value };
    }),
  } as unknown as Gamepad;
}

describe("gamepad input", () => {
  it("preserves standard analog travel and rejects missing or corrupt values", () => {
    const input = new BrowserVehicleInput(new EventTarget() as Window);
    expect(input.sample([pad(0, "One", { 0: 0.5, 1: 1, 6: 0.3, 7: 0.8 }, [-0.56])]))
      .toMatchObject({ drive: 0.5, steer: expect.closeTo(-0.5), brake: 0.5, handbrake: 1 });
    expect(input.sample([pad(0, "One", { 7: NaN }, [Infinity])])).toEqual(NEUTRAL_VEHICLE_INPUT);
    expect(input.sample([{ ...pad(0, "One", { 7: 1 }), connected: false }])).toEqual(NEUTRAL_VEHICLE_INPUT);
    expect(input.sample([{ ...pad(0), buttons: [], axes: [] }])).toEqual(NEUTRAL_VEHICLE_INPUT);
    input.dispose();
  });

  it("maps all eight actions, including signed axes with deadzone and button steering", () => {
    const input = new BrowserVehicleInput(new EventTarget() as Window, {
      gamepadIndex: 3, deadzone: 0.2,
      gamepad: {
        forward: "A1-", reverse: "A1+", left: "B14", right: "B15",
        brake: "B4", handbrake: "B5", useItem: "A2+", recover: "B9",
      },
    });
    const sample = (values: Record<number, number>, axes: number[]) =>
      input.sample([pad(0), null, null, pad(3, "Four", values, axes)]);
    expect(sample({ 7: 1, 2: 1, 3: 1 }, [1, 0.2, 0])).toEqual(NEUTRAL_VEHICLE_INPUT);
    const held = { 4: 0.75, 5: 1, 9: 1, 14: 1 };
    expect(sample(held, [0, -0.6, 1])).toEqual({
      drive: expect.closeTo(0.5), steer: -1, brake: 0.75, handbrake: 1, useItem: true, recover: true,
    });
    expect(sample(held, [0, -0.6, 1]).useItem).toBe(false);
    expect(sample({ 15: 1 }, [0, 1])).toMatchObject({ drive: -1, steer: 1 });
    expect(sample({}, [0, 0, 1]).useItem).toBe(true);
    input.dispose();
  });

  it("requires a fresh item and recovery press on reconnect without suppressing the keyboard", () => {
    const target = new EventTarget();
    const input = new BrowserVehicleInput(target as Window);
    const held = pad(0, "One", { 2: 1, 3: 1 });
    input.syncGamepadButtons(held);
    expect(input.sample([held])).toEqual(NEUTRAL_VEHICLE_INPUT);
    target.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyE" }));
    expect(input.sample([held]).useItem).toBe(true);
    expect(input.sample([held])).toEqual(NEUTRAL_VEHICLE_INPUT);
    input.sample([pad(0)]);
    expect(input.sample([held])).toMatchObject({ recover: true, useItem: true });
    input.dispose();
  });

  it("captures deliberate motion, ignoring drift and controls held before the click", () => {
    const held = pad(0, "One", { 1: 1 }, [-0.8]);
    const capture = new GamepadCapture(held);
    expect(capture.poll(held)).toBeUndefined();
    expect(capture.poll(pad(0, "One", { 1: 0.3 }, [-0.4, 0.3]))).toBeUndefined();
    expect(capture.poll(held)).toBeUndefined();
    expect(capture.poll(pad(0))).toBeUndefined();
    expect(capture.poll(held)).toBe("B1");
    expect(new GamepadCapture(pad(0)).poll(pad(0, "One", {}, [-0.8]))).toBe("A0-");
    expect(new GamepadCapture(pad(0)).poll(pad(0, "One", {}, [0.1, 1]))).toBe("A1+");
  });

  it("survives missing and blocked browser support", () => {
    expect(readGamepads({} as Navigator)).toBeUndefined();
    expect(readGamepads({ getGamepads: () => { throw new Error("blocked"); } })).toBeUndefined();
  });
});

describe("gamepad slots", () => {
  it("preserves other players and reconnects a known device at a new browser index", () => {
    const slots = new GamepadSlots(4);
    const two = pad(1, "Two");
    slots.update([pad(0), two]);
    slots.update([null, two]);
    expect(slots.pads).toEqual([null, two, null, null]);
    const replacement = pad(0, "Three");
    slots.update([replacement, two]);
    expect(slots.pads).toEqual([null, two, replacement, null]);
    const returned = pad(5);
    slots.update([replacement, two, null, null, null, returned]);
    expect(slots.pads).toEqual([returned, two, replacement, null]);
    const next = pad(5, "One", { 7: 1 });
    expect(slots.update([replacement, two, null, null, null, next])).toBe(false);
    expect(slots.pads[0]).toBe(next);
  });

  it("reserves exact matches for identical models before considering moved devices", () => {
    const slots = new GamepadSlots(4);
    slots.update([pad(0), pad(1)]);
    slots.update([null, pad(1), pad(2)]);
    expect(slots.pads.map((device) => device?.index)).toEqual([2, 1, undefined, undefined]);
    slots.update([null, pad(1), { ...pad(2), connected: false }]);
    expect(slots.pads[0]).toBeNull();
    expect(slots.pads[1]?.index).toBe(1);
  });

  it("detects a disconnect even when the browser leaves an empty array slot", () => {
    const slots = new GamepadSlots(4);
    slots.update([pad(0), pad(1, "Two")]);
    const sparse = new Array<Gamepad | null>(2);
    sparse[1] = pad(1, "Two");
    expect(slots.update(sparse)).toBe(true);
    expect(slots.pads[0]).toBeNull();
    expect(slots.pads[1]?.id).toBe("Two");
  });

  it("keeps reservations during a race and fills every available slot back in the lobby", () => {
    const slots = new GamepadSlots(4);
    slots.update([pad(0, "Old"), pad(1, "Two"), pad(2, "One"), null]);
    const devices = [pad(0, "One"), pad(1, "Two"), pad(2, "Twin"), pad(3, "Twin")];
    slots.update(devices);
    expect(slots.pads[0]).toBeNull();
    expect(slots.pads[2]?.index).toBe(0);
    expect(slots.update(devices, true)).toBe(true);
    expect(new Set(slots.pads)).toEqual(new Set(devices));
    expect(slots.pads[2]?.index).toBe(0);
    expect(slots.update(devices, true)).toBe(false);
  });

  it("swaps devices without changing player profiles or assigning one device twice", () => {
    const slots = new GamepadSlots(2);
    const devices = [pad(0), pad(1, "Two"), pad(2, "Spare")];
    slots.update(devices);
    slots.assign(0, 1, devices);
    expect(slots.pads).toEqual([devices[1], devices[0]]);
    slots.assign(1, 2, devices);
    expect(slots.pads).toEqual([devices[1], devices[2]]);
    slots.update([null, devices[1]!, devices[2]!]);
    expect(slots.pads).toEqual([devices[1], devices[2]]);
  });
});
