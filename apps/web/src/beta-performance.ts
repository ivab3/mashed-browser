import type { CombatSnapshot, RuntimeEventBus } from "@mashed/core";
import type { RendererMetrics } from "@mashed/renderer";

type Position = readonly [number, number, number];

// Exercise the M1 soak budgets in the renderer without adding hits or changing the race.
const PROJECTILES = 12;
const BURSTS = 8;
const PARTICLES = 128;

function timing(samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b);
  return {
    count: sorted.length,
    median: sorted[Math.floor((sorted.length - 1) / 2)] ?? 0,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
    maximum: sorted.at(-1) ?? 0,
  };
}

/** One continuous sample after the countdown. Only constructed in the QA query mode. */
export class BetaPerformance {
  readonly #frames: number[] = [];
  readonly #steps: number[] = [];
  readonly #renders: number[] = [];
  #warmupStart?: number;
  #start?: number;
  #previous?: number;
  #nextBurst = 0;
  #droppedSeconds = 0;
  #fullLoadFrames = 0;
  #minimumVehicles = Infinity;
  #minimumWidth = Infinity;
  #minimumHeight = Infinity;
  #peakDraws = 0;
  #peakTriangles = 0;

  scene(combat: CombatSnapshot, [x, y, z]: Position, events: RuntimeEventBus): CombatSnapshot {
    const projectiles = [...combat.projectiles];
    for (let i = projectiles.length; i < PROJECTILES; i++) {
      const angle = 2 * Math.PI * i / PROJECTILES + combat.elapsedSeconds;
      const position: Position = [x + 4 * Math.cos(angle), y + 1, z + 4 * Math.sin(angle)];
      projectiles.push({
        id: -1 - i, ownerId: "qa", weapon: "rocket", position, previousPosition: position,
        velocity: [0, 0, 0], ageSeconds: 0,
      });
    }
    if (combat.elapsedSeconds >= this.#nextBurst) {
      this.#nextBurst = combat.elapsedSeconds + 0.5;
      for (let i = 0; i < BURSTS; i++) {
        events.emit({
          type: "renderer:burst", position: projectiles[i]!.position,
          color: 0xff9f43, count: PARTICLES / BURSTS, durationSeconds: 0.5,
        });
      }
    }
    return { ...combat, projectiles };
  }

  step(milliseconds: number): void {
    if (this.#start !== undefined) this.#steps.push(milliseconds);
  }

  frame(now: number, renderMs: number, droppedSeconds: number, vehicles: number, metrics: RendererMetrics) {
    this.#warmupStart ??= now;
    if (now - this.#warmupStart < 1000) return;
    if (this.#start === undefined) {
      this.#start = this.#previous = now;
      performance.clearResourceTimings();
      return;
    }
    this.#frames.push(now - this.#previous!);
    this.#previous = now;
    this.#renders.push(renderMs);
    this.#droppedSeconds += droppedSeconds;
    this.#minimumVehicles = Math.min(this.#minimumVehicles, vehicles);
    this.#minimumWidth = Math.min(this.#minimumWidth, metrics.drawingBufferWidth);
    this.#minimumHeight = Math.min(this.#minimumHeight, metrics.drawingBufferHeight);
    this.#peakDraws = Math.max(this.#peakDraws, metrics.drawCalls);
    this.#peakTriangles = Math.max(this.#peakTriangles, metrics.triangles);
    if (metrics.combatProjectiles >= PROJECTILES && metrics.burstEffects >= BURSTS && metrics.particles >= PARTICLES) {
      this.#fullLoadFrames++;
    }
    const seconds = (now - this.#start) / 1000;
    if (seconds < 6) return;
    const frameMs = timing(this.#frames);
    const stepMs = timing(this.#steps);
    const renderCpuMs = timing(this.#renders);
    const fps = frameMs.count / seconds;
    const resources = performance.getEntriesByType("resource").length;
    const checks = {
      fullHD: this.#minimumWidth >= 1920 && this.#minimumHeight >= 1080,
      fourCars: this.#minimumVehicles === 4,
      effects: this.#fullLoadFrames >= frameMs.count * 0.9,
      simulation: this.#droppedSeconds === 0 && Math.abs(stepMs.count - seconds * 60) <= 1.01,
      cadence: fps >= 59 && frameMs.p95 <= 20,
      physics: stepMs.count > 0 && stepMs.p95 <= 4,
      render: renderCpuMs.p95 <= 8,
      offline: resources === 0,
    };
    return {
      seconds, fps, frameMs, stepMs, renderCpuMs, resources, droppedSeconds: this.#droppedSeconds,
      minimumVehicles: this.#minimumVehicles, fullLoadFrames: this.#fullLoadFrames,
      width: this.#minimumWidth, height: this.#minimumHeight,
      peakDraws: this.#peakDraws, peakTriangles: this.#peakTriangles, checks,
    };
  }
}

export type BetaReport = NonNullable<ReturnType<BetaPerformance["frame"]>>;
