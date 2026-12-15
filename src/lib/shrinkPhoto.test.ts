import { describe, it, expect, afterEach, vi } from "vitest";
import {
  shouldShrink,
  shrinkTo,
  jpegName,
  shrinkForUpload,
  MAX_UPLOAD_EDGE,
  SHRINK_ABOVE_BYTES,
} from "./shrinkPhoto";

/**
 * The rule that matters most here is the one about failing.
 *
 * This runs between a nurse pressing the button and the photograph reaching
 * the patient's record. If it ever throws, or hands back something the upload
 * cannot use, it has broken the thing it was added to speed up - so every
 * case below that cannot produce a smaller file has to produce the ORIGINAL,
 * not an error.
 */
const MB = 1024 * 1024;
const fileOf = (bytes: number, type = "image/jpeg", name = "IMG_0001.jpg") =>
  new File([new Uint8Array(1)], name, { type, lastModified: 1 }) as File & {
    size: number;
  };

/** File.size is read-only, so it is defined per test. */
const sized = (bytes: number, type = "image/jpeg", name = "IMG_0001.jpg") => {
  const f = fileOf(bytes, type, name);
  Object.defineProperty(f, "size", { value: bytes });
  return f;
};

describe("shouldShrink", () => {
  it("shrinks the big ones, which are the ones that time out", () => {
    expect(shouldShrink(6.7 * MB, "image/jpeg")).toBe(true);
    expect(shouldShrink(2.1 * MB, "image/jpeg")).toBe(true);
  });

  it("leaves a median photo completely alone", () => {
    // 667 kB is the clinic's median and already uploads quickly. Re-encoding
    // it would cost quality and buy nothing.
    expect(shouldShrink(667 * 1024, "image/jpeg")).toBe(false);
  });

  it("still shrinks a small file on a huge canvas", () => {
    expect(shouldShrink(400 * 1024, "image/png", 4032, 3024)).toBe(true);
  });

  it("never touches a vector or an animation", () => {
    // Re-encoding either to a flat JPEG destroys the thing itself.
    expect(shouldShrink(5 * MB, "image/svg+xml")).toBe(false);
    expect(shouldShrink(5 * MB, "image/gif")).toBe(false);
  });

  it("ignores anything that is not an image", () => {
    expect(shouldShrink(9 * MB, "application/pdf")).toBe(false);
  });

  it("ignores a nonsense size", () => {
    expect(shouldShrink(0, "image/jpeg")).toBe(false);
    expect(shouldShrink(Number.NaN, "image/jpeg")).toBe(false);
  });

  it("sits the threshold where the comment says it does", () => {
    expect(shouldShrink(SHRINK_ABOVE_BYTES, "image/jpeg")).toBe(false);
    expect(shouldShrink(SHRINK_ABOVE_BYTES + 1, "image/jpeg")).toBe(true);
  });
});

describe("shrinkTo", () => {
  it("caps the longest edge and keeps the shape", () => {
    // A 4032x3024 phone photo, 4:3.
    const out = shrinkTo(4032, 3024);
    expect(Math.max(out.width, out.height)).toBe(MAX_UPLOAD_EDGE);
    expect(out.width / out.height).toBeCloseTo(4032 / 3024, 2);
  });

  it("caps a portrait by its height", () => {
    const out = shrinkTo(3024, 4032);
    expect(out.height).toBe(MAX_UPLOAD_EDGE);
    expect(out.width).toBe(1536);
  });

  it("NEVER enlarges a photo that is already smaller", () => {
    // Upscaling invents detail that was never captured - on a clinical photo
    // that is worse than leaving it small.
    expect(shrinkTo(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("survives a zero-sized image rather than dividing by it", () => {
    expect(shrinkTo(0, 0)).toEqual({ width: 1, height: 1 });
  });
});

describe("jpegName", () => {
  it("renames to .jpg, because the bytes are now a JPEG", () => {
    expect(jpegName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(jpegName("photo.png")).toBe("photo.jpg");
  });

  it("copes with a name that has no extension at all", () => {
    // Some phone cameras hand over exactly this.
    expect(jpegName("IMG_0001")).toBe("IMG_0001.jpg");
  });

  it("never produces a bare dot-jpg from an empty name", () => {
    expect(jpegName("")).toBe("photo.jpg");
  });
});

describe("shrinkForUpload — the original always comes back", () => {
  const originalCreate = (globalThis as Record<string, unknown>)
    .createImageBitmap;
  afterEach(() => {
    (globalThis as Record<string, unknown>).createImageBitmap = originalCreate;
  });

  it("returns the original when there is no decoder", async () => {
    // jsdom, and any browser that cannot read the format.
    (globalThis as Record<string, unknown>).createImageBitmap = undefined;
    const file = sized(5 * MB);
    const out = await shrinkForUpload(file);
    expect(out.file).toBe(file);
    expect(out.shrunk).toBe(false);
  });

  it("returns the original when decoding THROWS", async () => {
    // An iPhone HEIC in a browser with no HEIC codec does exactly this, and
    // it must not stop the photo reaching the patient's record.
    (globalThis as Record<string, unknown>).createImageBitmap = vi
      .fn()
      .mockRejectedValue(new Error("unsupported image format"));
    const file = sized(5 * MB, "image/heic", "IMG_0002.HEIC");
    const out = await shrinkForUpload(file);
    expect(out.file).toBe(file);
    expect(out.shrunk).toBe(false);
  });

  it("does not even try on a photo below the threshold", async () => {
    const decode = vi.fn();
    (globalThis as Record<string, unknown>).createImageBitmap = decode;
    const file = sized(667 * 1024);
    const out = await shrinkForUpload(file);
    expect(decode).not.toHaveBeenCalled();
    expect(out.file).toBe(file);
  });

  it("does not try to re-encode a GIF", async () => {
    const decode = vi.fn();
    (globalThis as Record<string, unknown>).createImageBitmap = decode;
    const out = await shrinkForUpload(sized(5 * MB, "image/gif", "clip.gif"));
    expect(decode).not.toHaveBeenCalled();
    expect(out.shrunk).toBe(false);
  });
});

describe("shrinkForUpload — when the canvas is available", () => {
  const realCreate = (globalThis as Record<string, unknown>).createImageBitmap;
  const realCreateEl = document.createElement.bind(document);

  /** A canvas that hands back a blob of whatever size the test asks for. */
  const stubCanvas = (blobBytes: number | null) => {
    (globalThis as Record<string, unknown>).createImageBitmap = vi
      .fn()
      .mockResolvedValue({ width: 4032, height: 3024, close: vi.fn() });
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag !== "canvas") return realCreateEl(tag);
      return {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: vi.fn() }),
        toBlob: (cb: (b: Blob | null) => void) =>
          cb(
            blobBytes === null
              ? null
              : ({ size: blobBytes, type: "image/jpeg" } as Blob),
          ),
      } as unknown as HTMLCanvasElement;
    });
  };

  afterEach(() => {
    (globalThis as Record<string, unknown>).createImageBitmap = realCreate;
    vi.restoreAllMocks();
  });

  it("hands back the smaller copy, renamed to .jpg", async () => {
    stubCanvas(900 * 1024);
    const out = await shrinkForUpload(
      sized(5 * MB, "image/heic", "IMG_0003.HEIC"),
    );
    expect(out.shrunk).toBe(true);
    expect(out.file.name).toBe("IMG_0003.jpg");
    expect(out.file.type).toBe("image/jpeg");
  });

  it("KEEPS THE ORIGINAL when the re-encode came out bigger", async () => {
    // Re-encoding can grow a file - a flat PNG becomes a noisy JPEG. Sending
    // the bigger one would make the exact problem this exists to fix worse.
    const file = sized(2 * MB);
    stubCanvas(3 * MB);
    const out = await shrinkForUpload(file);
    expect(out.file).toBe(file);
    expect(out.shrunk).toBe(false);
  });

  it("keeps the original when the canvas produces nothing at all", async () => {
    const file = sized(2 * MB);
    stubCanvas(null);
    const out = await shrinkForUpload(file);
    expect(out.file).toBe(file);
  });
});
