import { describe, expect, it } from "vitest";
import {
  PROTOCOLS, PROTOCOL_ORDER, SCALE_MAX, SCALE_MIN, cycleSeconds, ease, isMood, isProtocolId, isTrigger,
  resolveProtocol, stateAt, totalSeconds,
} from "../src/shared/breath";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("breath protocols", () => {
  it("uses Stillpoint phase seconds and the section 9.1 lengths", () => {
    expect(PROTOCOLS.box.phases.map((p) => p.seconds)).toEqual([4, 4, 4, 4]);
    expect(PROTOCOLS["4-7-8"].phases.map((p) => p.seconds)).toEqual([4, 7, 8]);
    expect(PROTOCOLS.physiological_sigh.phases.map((p) => p.seconds)).toEqual([2, 1, 6]);
    expect(PROTOCOLS.coherent.phases.map((p) => p.seconds)).toEqual([5.5, 5.5]);
    expect(totalSeconds(PROTOCOLS.box)).toBe(128); // 2 min
    expect(totalSeconds(PROTOCOLS["4-7-8"])).toBe(57); // 1 min
    expect(totalSeconds(PROTOCOLS.physiological_sigh)).toBe(117); // 2 min
    expect(totalSeconds(PROTOCOLS.coherent)).toBe(297); // 5 min
  });

  it("has a coherent cycle of 11 s, not 12 s (Stillpoint rounding bug)", () => {
    expect(cycleSeconds(PROTOCOLS.coherent)).toBe(11);
    const p = PROTOCOLS.coherent;
    expect(stateAt(p, 5499).phase.kind).toBe("in");
    expect(stateAt(p, 5500).phase.kind).toBe("out");
    expect(stateAt(p, 11000)).toMatchObject({ cycle: 2, phaseIndex: 0 });
    // No drift after 26 cycles.
    expect(stateAt(p, 26 * 11000 + 5600)).toMatchObject({ cycle: 27, phaseIndex: 1 });
  });

  it("ids match the calm_sessions CHECK constraint", () => {
    const sql = readFileSync(join(__dirname, "..", "migrations", "0001_init.sql"), "utf8");
    const check = /protocol TEXT NOT NULL CHECK \(protocol IN \(([^)]*)\)\)/.exec(sql)![1]!;
    for (const id of PROTOCOL_ORDER) expect(check).toContain(`'${id}'`);
    expect(PROTOCOL_ORDER).toHaveLength(4);
  });

  it("resolves aliases from Stillpoint and the prototype", () => {
    expect(resolveProtocol("sigh")?.id).toBe("physiological_sigh");
    expect(resolveProtocol("phys-sigh")?.id).toBe("physiological_sigh");
    expect(resolveProtocol("478")?.id).toBe("4-7-8");
    expect(resolveProtocol("c478")?.id).toBe("4-7-8");
    expect(resolveProtocol(" Coherent ")?.id).toBe("coherent");
    expect(resolveProtocol("nope")).toBeNull();
  });

  it("validates ids, moods and triggers", () => {
    expect(isProtocolId("box")).toBe(true);
    expect(isProtocolId("toString")).toBe(false);
    expect(isMood(3)).toBe(true);
    expect(isMood(0)).toBe(false);
    expect(isMood(2.5)).toBe(false);
    expect(isTrigger("manual")).toBe(true);
    expect(isTrigger("frozen")).toBe(false);
  });
});

describe("stateAt", () => {
  const box = PROTOCOLS.box;

  it("walks the box phases with a countdown and cycle counter", () => {
    expect(stateAt(box, 0)).toMatchObject({ done: false, cycle: 1, cycles: 8, phaseIndex: 0, countdown: 4 });
    expect(stateAt(box, 3001)).toMatchObject({ phaseIndex: 0, countdown: 1 });
    expect(stateAt(box, 4000)).toMatchObject({ phaseIndex: 1, countdown: 4 });
    expect(stateAt(box, 8000).phase.kind).toBe("out");
    expect(stateAt(box, 12000)).toMatchObject({ phaseIndex: 3 });
    expect(stateAt(box, 16000)).toMatchObject({ cycle: 2, phaseIndex: 0 });
  });

  it("scales the circle: grows on In, keeps on Hold, shrinks on Out", () => {
    expect(stateAt(box, 0).scale).toBeCloseTo(SCALE_MIN);
    expect(stateAt(box, 2000).scale).toBeCloseTo((SCALE_MIN + SCALE_MAX) / 2);
    expect(stateAt(box, 3999).scale).toBeCloseTo(SCALE_MAX, 3);
    expect(stateAt(box, 6000).scale).toBeCloseTo(SCALE_MAX);
    expect(stateAt(box, 11999).scale).toBeCloseTo(SCALE_MIN, 3);
    expect(stateAt(box, 14000).scale).toBeCloseTo(SCALE_MIN);
  });

  it("is continuous across phase and cycle boundaries", () => {
    for (const id of PROTOCOL_ORDER) {
      const p = PROTOCOLS[id];
      const total = totalSeconds(p) * 1000;
      let prev = stateAt(p, 0).scale;
      for (let t = 10; t < total; t += 10) {
        const s = stateAt(p, t).scale;
        expect(Math.abs(s - prev)).toBeLessThan(0.02);
        prev = s;
      }
    }
  });

  it("splits the sigh into two inhales then a long exhale", () => {
    const p = PROTOCOLS.physiological_sigh;
    expect(stateAt(p, 1999).scale).toBeLessThan(stateAt(p, 2999).scale);
    expect(stateAt(p, 2500).phase.label).toBe("In again");
    expect(stateAt(p, 3000).phase.kind).toBe("out");
  });

  it("ends at the total length", () => {
    expect(stateAt(box, 127999).done).toBe(false);
    expect(stateAt(box, 128000)).toMatchObject({ done: true, cycle: 8, progress: 1, countdown: 0 });
    expect(stateAt(box, -50)).toMatchObject({ done: false, cycle: 1, phaseIndex: 0 });
  });

  it("eases between 0 and 1", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5);
    expect(ease(2)).toBe(1);
  });
});
