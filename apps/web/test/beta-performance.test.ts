import { RuntimeEventBus, type CombatSnapshot } from "@mashed/core";
import { describe, expect, it, vi } from "vitest";
import { BetaPerformance } from "../src/beta-performance.js";

const metrics = {
  drawingBufferWidth: 1920, drawingBufferHeight: 1080,
  drawCalls: 200, triangles: 31400, geometries: 112, textures: 76, sceneObjects: 15,
  combatPickups: 3, combatProjectiles: 12, burstEffects: 8, particles: 128,
};

describe("beta performance", () => {
  it("adds render-only load, preserves real projectiles and spaces bursts by simulation time", () => {
    const sample = new BetaPerformance();
    const events = new RuntimeEventBus();
    const received = vi.fn();
    events.subscribe(received);
    const combat: CombatSnapshot = {
      elapsedSeconds: 0, players: [], pickups: [],
      projectiles: [{
        id: 1, weapon: "rocket", ownerId: "P1", position: [1, 2, 3], previousPosition: [0, 2, 3],
        velocity: [0, 0, 0], ageSeconds: 0,
      }],
    };
    const scene = sample.scene(combat, [0, 0, 0], events);
    expect(scene.projectiles[0]).toBe(combat.projectiles[0]);
    expect(combat.projectiles).toHaveLength(1);
    expect(new Set(scene.projectiles.map(({ id }) => id)).size).toBe(12);
    sample.scene({ ...combat, elapsedSeconds: 0.49 }, [0, 0, 0], events);
    expect(received).toHaveBeenCalledTimes(8);
    expect(received).toHaveBeenCalledWith(expect.objectContaining({ type: "renderer:burst", count: 16 }));
    sample.scene({ ...combat, elapsedSeconds: 0.5 }, [0, 0, 0], events);
    expect(received).toHaveBeenCalledTimes(16);
  });

  it("excludes warmup and measures individual steps even on multi-step frames", () => {
    const sample = new BetaPerformance();
    sample.frame(0, 100, 1, 1, metrics);
    sample.step(100);
    sample.frame(1000, 100, 1, 1, metrics);
    let report;
    for (let i = 1; i <= 360; i++) {
      if (i % 2 === 0) {
        sample.step(3);
        sample.step(4);
      }
      report = sample.frame(1000 + i * 1000 / 60, 8, 0, 4, metrics);
    }
    expect(report?.stepMs).toEqual({ count: 360, median: 3, p95: 4, maximum: 4 });
    expect(report?.fps).toBe(60);
    expect(Object.values(report!.checks).every(Boolean)).toBe(true);
  });

  it("fails individual budgets, incomplete load, a single low-resolution frame and missing steps", () => {
    const sample = new BetaPerformance();
    sample.frame(0, 0, 0, 4, metrics);
    sample.frame(1000, 0, 0, 4, metrics);
    let report;
    for (let i = 1; i <= 300; i++) {
      sample.step(i > 280 ? 5 : 1);
      report = sample.frame(1000 + i * 20, 9, i === 1 ? 0.2 : 0, i === 1 ? 3 : 4, {
        ...metrics, particles: i <= 40 ? 127 : 128, drawingBufferWidth: i === 1 ? 1280 : 1920,
      });
    }
    expect(report?.checks).toEqual({
      fullHD: false, fourCars: false, effects: false, simulation: false, cadence: false,
      physics: false, render: false, offline: true,
    });
  });
});
