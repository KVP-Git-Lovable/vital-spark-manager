import { describe, expect, it } from "vitest";
import { embeddableVideo, VIDEO_PROVIDER_LABEL } from "./videoEmbed";

/**
 * What is allowed to become an iframe on a screen facing a patient.
 *
 * The URL comes out of an article's jsonb, typed by a clinician, and the
 * result is put straight into a frame's src. So the tests below are mostly
 * about what must NOT be embedded: a lookalike host, a different scheme, a
 * page that merely mentions a video. Anything refused here still renders as
 * an ordinary link, which is what the article did before this existed.
 */

describe("YouTube", () => {
  it("recognises the forms a clinician will actually paste", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/live/dQw4w9WgXcQ",
    ]) {
      const v = embeddableVideo(url);
      expect(v, url).not.toBeNull();
      expect(v!.provider).toBe("youtube");
      expect(v!.id).toBe("dQw4w9WgXcQ");
    }
  });

  it("keeps the extra query a share link carries, without letting it through", () => {
    // "?si=..." and "&t=42" ride along on a copied link. The id is taken and
    // the rest is dropped, so none of it reaches the frame.
    const v = embeddableVideo("https://youtu.be/dQw4w9WgXcQ?si=AbCdEf&t=42");
    expect(v!.id).toBe("dQw4w9WgXcQ");
    expect(v!.embedUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1");
  });

  it("plays through nocookie, and does not offer other people's videos after", () => {
    const v = embeddableVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(v!.embedUrl).toContain("youtube-nocookie.com");
    expect(v!.embedUrl).toContain("rel=0");
    expect(v!.embedUrl).not.toContain("//www.youtube.com/");
  });

  it("builds the embed from the id rather than from the input", () => {
    // The whole injection defence: whatever the article holds, the src is a
    // string this module assembled.
    const v = embeddableVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=evil");
    expect(v!.embedUrl).not.toContain("evil");
  });
});

describe("Vimeo", () => {
  it("recognises both forms", () => {
    expect(embeddableVideo("https://vimeo.com/123456789")).toMatchObject({
      provider: "vimeo", id: "123456789", embedUrl: "https://player.vimeo.com/video/123456789",
    });
    expect(embeddableVideo("https://player.vimeo.com/video/123456789")).toMatchObject({
      provider: "vimeo", id: "123456789",
    });
  });

  it("will not take a word where a number belongs", () => {
    expect(embeddableVideo("https://vimeo.com/channels/staffpicks")).toBeNull();
  });
});

describe("what must never be embedded", () => {
  it("refuses a lookalike host", () => {
    // The reason the host is compared exactly rather than with includes().
    for (const url of [
      "https://youtube.com.example.net/watch?v=dQw4w9WgXcQ",
      "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
      "https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ",
      "https://myyoutu.be/dQw4w9WgXcQ",
      "https://vimeo.com.attacker.io/123456789",
    ]) {
      expect(embeddableVideo(url), url).toBeNull();
    }
  });

  it("refuses anything that is not https", () => {
    expect(embeddableVideo("http://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(embeddableVideo("javascript:alert(1)")).toBeNull();
    expect(embeddableVideo("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(embeddableVideo("//www.youtube.com/embed/dQw4w9WgXcQ")).toBeNull();
  });

  it("refuses an id that is not shaped like one", () => {
    expect(embeddableVideo("https://www.youtube.com/watch?v=../../etc/passwd")).toBeNull();
    expect(embeddableVideo("https://www.youtube.com/watch?v=ab")).toBeNull();
    expect(embeddableVideo("https://www.youtube.com/watch?v=")).toBeNull();
    expect(embeddableVideo("https://www.youtube.com/watch")).toBeNull();
    // Only `v` names a video on a watch URL; no other parameter stands in.
    expect(embeddableVideo("https://www.youtube.com/watch?x=dQw4w9WgXcQ")).toBeNull();
    expect(embeddableVideo("https://www.youtube.com/watch?list=dQw4w9WgXcQ")).toBeNull();
  });

  it("refuses an ordinary web page, which is what most article links are", () => {
    // Every "video" resource in the clinic's data today is one of these: an
    // AAD page about a treatment. It stays a link, as it should.
    expect(embeddableVideo("https://www.aad.org/public/diseases/a-z/vitiligo-self-care")).toBeNull();
    expect(embeddableVideo("https://www.aad.org/news/how-to-get-the-best-results-from-fillers")).toBeNull();
  });

  it("refuses nothing-at-all without throwing", () => {
    for (const bad of [null, undefined, "", "   ", 7, {}, [], "not a url"]) {
      expect(embeddableVideo(bad)).toBeNull();
    }
  });
});

describe("labels", () => {
  it("names each provider for a resource with no title", () => {
    expect(VIDEO_PROVIDER_LABEL.youtube).toBe("YouTube video");
    expect(VIDEO_PROVIDER_LABEL.vimeo).toBe("Vimeo video");
  });
});
