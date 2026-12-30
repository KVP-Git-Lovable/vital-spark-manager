import { describe, expect, it, vi } from "vitest";
import { defaultSettings } from "./defaults";
import { improveBlog } from "./improve";
import { applyPatch } from "./improve";
import { draftNotes } from "./ai";
import { pickPhrase } from "./phrase";
import { phraseMatcher } from "./seo";
import type { AgentSettings, Blog } from "./types";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const s = { ...defaultSettings(), phrases: "", targetScore: 80, profile: { name: "The Skin Clinic", links: [{ term: "Chemical Peels", to: "/treatments/chemical-peels", label: "Chemical Peels" }] } } as unknown as AgentSettings;

describe("pickPhrase", () => {
  it.each([
    ["What to Expect During a HydraFacial at The Skin Clinic", "hydrafacial"],
    ["Managing Eczema and Psoriasis in Mangaluru’s Humid Climate", "eczema and psoriasis"],
    ["A guide to chemical peels for acne marks", "chemical peels"],
    ["Laser Hair Reduction in Mangalore: what to know", "laser hair reduction"],
  ])("%s", (title, phrase) => {
    expect(pickPhrase(title, s)).toBe(phrase);
    expect(phraseMatcher(phrase)(title)).toBe(true);
  });
});

describe("a draft with no search phrase", () => {
  it("reaches the target even when the AI step changes nothing", async () => {
    const words = "gentle care for healthy skin ".repeat(130);
    const blog = {
      id: "1",
      title: "What to Expect During a HydraFacial at The Skin Clinic",
      intro: "A HydraFacial is a gentle treatment.",
      sections: [{ h: "Before", t: words }, { h: "After", t: "Keep it simple." }],
      faq: [{ q: "a?", a: "b" }, { q: "c?", a: "d" }, { q: "e?", a: "f" }],
      pictures: [{ brief: "A calm treatment room", alt: "A calm treatment room with soft light" }],
      seo: { keyword: "", title: "HydraFacial in Mangaluru | The Skin Clinic", description: "Learn what to expect during a HydraFacial in Mangaluru at The Skin Clinic. Our dermatologists offer medical-grade cleansing.", slug: "what-to-expect" },
      noLink: {},
    } as unknown as Blog;
    const out = await improveBlog(blog, s, async () => ({}));
    expect(out.blog.seo.keyword).toBe("hydrafacial");
    expect(out.after).toBeGreaterThanOrEqual(80);
  });
});

describe("keeping drafts clean", () => {
  it("adds no text to a blog that is already long enough", () => {
    const blog = { title: "Acne", intro: "word ".repeat(650), sections: [{ h: "One", t: "Text" }], faq: [], pictures: [], seo: { keyword: "", title: "", description: "", slug: "" }, noLink: {} } as unknown as Blog;
    expect(applyPatch(blog, { additions: [{ index: 0, text: "Another paragraph that says much the same thing again." }] }, s).blog.sections[0]!.t).toBe("Text");
  });
  it("does not ask the writer for videos", () =>
    expect(draftNotes("Headings are statements, and the posts end with a 'More to watch & read' section featuring video content.")).toBe("Headings are statements. Never list videos or further reading."));
});
