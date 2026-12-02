import { describe, expect, it } from "vitest";
import { drawMasked, MASK_FILL, type MaskTarget } from "./maskPhoto";
import type { MaskRect } from "./faceMask";

/**
 * The drawing itself.
 *
 * jsdom has no 2D context, so the calls are recorded rather than rendered -
 * the same approach compareExport.test.ts takes. What is being checked is the
 * ORDER (photograph first, bars over it) and that the bars are opaque, because
 * either one wrong produces a file called a mask that is not one.
 */

function recorder() {
  const calls: string[] = [];
  const ctx: MaskTarget = {
    fillStyle: "",
    drawImage: (_i, dx, dy, dw, dh) => { calls.push(`draw ${dx},${dy},${dw},${dh}`); },
    fillRect: (x, y, w, h) => { calls.push(`fill[${ctx.fillStyle}] ${x},${y},${w},${h}`); },
  };
  return { ctx, calls };
}

const IMAGE = {} as CanvasImageSource;
const RECTS: MaskRect[] = [
  { x: 10, y: 20, w: 100, h: 30 },
  { x: 40, y: 80, w: 40, h: 20 },
];

describe("drawing a masked copy", () => {
  it("draws the photograph first and the bars over it", () => {
    // The other way round and the bars are underneath the picture.
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS);
    expect(calls[0]).toBe("draw 0,0,200,150");
    expect(calls).toHaveLength(3);
  });

  it("fills every rectangle it was given", () => {
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS);
    expect(calls[1]).toContain("10,20,100,30");
    expect(calls[2]).toContain("40,80,40,20");
  });

  it("fills them opaque", () => {
    // A translucent bar leaves a recognisable face underneath it.
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 200, 150, RECTS);
    expect(MASK_FILL).toBe("#000000");
    for (const call of calls.slice(1)) expect(call).toContain(`fill[${MASK_FILL}]`);
  });

  it("refuses to draw a mask with nothing masked", () => {
    // Drawing the photograph and no bars would put an unmasked face in the
    // bucket under a name the patient view trusts.
    const { ctx, calls } = recorder();
    expect(() => drawMasked(ctx, IMAGE, 200, 150, [])).toThrow(/nothing masked/i);
    expect(calls).toHaveLength(0);
  });

  it("draws the photograph at the canvas size, not the box size", () => {
    const { ctx, calls } = recorder();
    drawMasked(ctx, IMAGE, 1280, 960, RECTS);
    expect(calls[0]).toBe("draw 0,0,1280,960");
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
