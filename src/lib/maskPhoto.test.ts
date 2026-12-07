import { describe, expect, it } from "vitest";
import { drawMasked, type MaskTarget } from "./maskPhoto";
import type { MaskRect } from "./faceMask";

/**
 * The drawing itself.
 *
 * jsdom has no 2D context, so the calls are recorded rather than rendered -
 * the same approach compareExport.test.ts takes. What is being checked is the
 * ORDER (photograph first, cover over it) and that the cover actually destroys
 * what is under it, because either one wrong produces a file called a mask
 * that is not one.
 *
 * The cover used to be flat black. The clinic asked for a blur instead, so it
 * is now a mosaic - the feature redrawn a few pixels wide and blown back up -
 * with a blur over the top. The mosaic is the part that protects: scaling
 * detail away is not reversible, where a gentle blur is.
 */

interface Call { op: string; args: number[]; filter: string; smoothing: boolean }

function recorder() {
  const calls: Call[] = [];
  const ctx: MaskTarget = {
    filter: "none",
    imageSmoothingEnabled: true,
    drawImage: (...a: unknown[]) => {
      const args = a.slice(1) as number[];
      calls.push({ op: "draw", args, filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled });
    },
    save: () => { calls.push({ op: "save", args: [], filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled }); },
    restore: () => { calls.push({ op: "restore", args: [], filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled }); },
    beginPath: () => { calls.push({ op: "beginPath", args: [], filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled }); },
    rect: (...a: number[]) => { calls.push({ op: "rect", args: a, filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled }); },
    clip: () => { calls.push({ op: "clip", args: [], filter: ctx.filter, smoothing: ctx.imageSmoothingEnabled }); },
  } as MaskTarget;
  return { ctx, calls };
}

const IMAGE = {} as CanvasImageSource;
const SURFACE = {} as CanvasImageSource;
const RECTS: MaskRect[] = [
  { x: 10, y: 20, w: 100, h: 30 },
  { x: 40, y: 80, w: 40, h: 20 },
];

describe("drawing a masked copy", () => {
  it("draws the photograph first and the cover over it", () => {
    // The other way round and the cover is underneath the picture.
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS);
    expect(calls[0]!.op).toBe("draw");
    expect(calls[0]!.args).toEqual([0, 0, 200, 150]);
  });

  it("clips each cover to its own rectangle", () => {
    // Unclipped, a blur bleeds over the clinical detail around it - which is
    // the part of the photograph the patient is actually being shown.
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS);
    const rects = calls.filter((c) => c.op === "rect").map((c) => c.args);
    expect(rects).toEqual([[10, 20, 100, 30], [40, 80, 40, 20]]);
    expect(calls.filter((c) => c.op === "clip")).toHaveLength(2);
    // Saved and restored around each, or the clip of the first would still be
    // in force for the second and only one feature would ever be covered.
    expect(calls.filter((c) => c.op === "save")).toHaveLength(2);
    expect(calls.filter((c) => c.op === "restore")).toHaveLength(2);
  });

  it("shrinks each feature to a few pixels before blowing it back up", () => {
    // This is what destroys the detail. Without the shrink the cover is a
    // plain blur, which is a convolution and can be undone.
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS, SURFACE);
    const draws = calls.filter((c) => c.op === "draw" && c.args.length === 8);
    expect(draws).toHaveLength(4);

    const [shrink, grow] = draws;
    // Source is the full rectangle, destination is a handful of pixels.
    expect(shrink!.args.slice(0, 4)).toEqual([10, 20, 100, 30]);
    expect(shrink!.args[2]! * shrink!.args[3]!).toBeGreaterThan(shrink!.args[6]! * shrink!.args[7]!);
    expect(shrink!.args[6]).toBeLessThanOrEqual(6);
    // And back the other way, reading the patch that was just written.
    expect(grow!.args.slice(4)).toEqual([10, 20, 100, 30]);
    expect(grow!.args[2]).toBe(shrink!.args[6]);
    expect(grow!.args[3]).toBe(shrink!.args[7]);
  });

  it("drops neighbouring detail on the way down and softens on the way up", () => {
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS, SURFACE);
    const draws = calls.filter((c) => c.op === "draw" && c.args.length === 8);
    // Smoothing OFF while shrinking, or the detail is averaged back in
    // instead of being thrown away.
    expect(draws[0]!.smoothing).toBe(false);
    // Blurred only on the way back up, so the blocks come back soft.
    expect(draws[0]!.filter).toBe("none");
    expect(draws[1]!.filter).toMatch(/^blur\(\d+px\)$/);
    expect(draws[1]!.smoothing).toBe(true);
  });

  it("leaves no filter set once it is done", () => {
    // A filter left on would blur whatever the caller drew next.
    const { ctx } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS, SURFACE);
    expect(ctx.filter).toBe("none");
  });

  it("reads the shrunken patch back from the surface, not the photograph", () => {
    // The small version exists only on the canvas. Reading the original
    // instead magnifies the feature's top-left corner, which is not a mask.
    const seen: CanvasImageSource[] = [];
    const { ctx } = recorder();
    const spy = { ...ctx, drawImage: (img: CanvasImageSource) => { seen.push(img); } } as MaskTarget;
    drawMasked(spy, IMAGE, 200, 150, RECTS, SURFACE);
    expect(seen[0]).toBe(IMAGE);
    for (const img of seen.slice(1)) expect(img).toBe(SURFACE);
  });

  it("refuses to draw a mask with nothing masked", () => {
    // Drawing the photograph and no cover would put an unmasked face in the
    // bucket under a name the patient view trusts.
    const { ctx, calls } = recorder();
    expect(() => drawMasked(ctx, IMAGE, 200, 150, [])).toThrow(/nothing masked/i);
    expect(calls).toHaveLength(0);
  });

  it("draws the photograph at the canvas size, not the box size", () => {
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 1280, 960, RECTS);
    expect(calls[0]!.args).toEqual([0, 0, 1280, 960]);
  });
});

describe("what the caller must not be handed", () => {
  it("does not expose a way to draw the photograph alone", async () => {
    // A source-level check, because the risk is a future edit adding a
    // convenience export that skips the bars. maskPhoto is the only entry
    // point, and drawMasked throws on an empty list.
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/lib/maskPhoto.ts", "utf8"));
    // Functions only - a colour constant draws nothing.
    const exported = [...source.matchAll(/^export (?:async )?function (\w+)/gm)].map((m) => m[1]);
    expect(exported.sort()).toEqual(["drawMasked", "maskPhoto"]);
  });
});
