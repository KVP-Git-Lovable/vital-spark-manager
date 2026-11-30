import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PatientVideoField } from "./PatientVideoField";
import type { KnowledgeResource } from "@/lib/knowledge";

/**
 * The box a doctor pastes a video into.
 *
 * It exists because attaching one was effectively impossible: the resource
 * editor is hidden in patient-only mode, which is the mode "Write patient
 * summary" opens. These tests hold down the two things that make it safe to
 * share one resources array with that editor - a functional update, and the
 * fifty-resource cap the database enforces - and the refusal that stops a
 * web page being filed as a video.
 */

const onChange = vi.fn();

/** What the component actually did to the array, given a starting list. */
function applied(start: KnowledgeResource[] = []) {
  expect(onChange).toHaveBeenCalledTimes(1);
  const update = onChange.mock.calls[0][0] as (c: KnowledgeResource[]) => KnowledgeResource[];
  expect(typeof update, "must update functionally, not with a captured array").toBe("function");
  return update(start);
}

const paste = (url: string) =>
  fireEvent.change(screen.getByLabelText("YouTube or Vimeo link"), { target: { value: url } });
const addIt = () => fireEvent.click(screen.getByRole("button", { name: /add video/i }));

beforeEach(() => vi.clearAllMocks());

describe("adding a video", () => {
  it("accepts a YouTube link and files it as a video resource", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    addIt();

    const next = applied();
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ kind: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(next[0].id).toBeTruthy();
    // resourceSchema requires a non-empty title; one is always supplied, or
    // the resource is dropped silently the next time it is read.
    expect(next[0].title).toBeTruthy();
  });

  it("accepts Vimeo too", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://vimeo.com/123456789");
    addIt();
    expect(applied()[0]).toMatchObject({ kind: "video", url: "https://vimeo.com/123456789" });
  });

  it("keeps the title the doctor typed", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://youtu.be/dQw4w9WgXcQ");
    fireEvent.change(screen.getByLabelText("Video title"), { target: { value: "How the laser works" } });
    addIt();
    expect(applied()[0].title).toBe("How the laser works");
  });

  it("appends to the list as it stands when the update runs, not as it was rendered", () => {
    // The hazard this guards: ResourceEditor's upload handler writes back the
    // array it captured at render. If the video field also used its captured
    // `value`, an upload finishing a moment after a video was added would
    // write a list that predates the video and silently drop it. So the
    // updater is applied to an array the component never saw.
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://youtu.be/dQw4w9WgXcQ");
    addIt();

    const arrivedMeanwhile: KnowledgeResource[] = [
      { id: "uploaded-after-render", kind: "image", title: "scan.png", path: "a/b/c.png" },
    ];
    const next = applied(arrivedMeanwhile);
    expect(next.map((r) => r.id)).toContain("uploaded-after-render");
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({ kind: "video" });
  });

  it("shows the doctor the actual player before they save", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    const frame = document.body.querySelector("iframe");
    expect(frame?.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });
});

describe("what it refuses", () => {
  it("refuses a web page, and says where it belongs instead", () => {
    // All three of the clinic's "video" resources are pages like this one.
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("https://www.aad.org/public/cosmetic/hair-removal");
    addIt();

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/not a video it can play/i)).toBeTruthy();
    expect(screen.getByText(/Attachments as a reference link/i)).toBeTruthy();
    expect(document.body.querySelector("iframe")).toBeNull();
  });

  it("refuses a dangerous address", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    paste("javascript:alert(1)");
    addIt();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.body.querySelector("iframe")).toBeNull();
  });

  it("will not take the fifty-first attachment", () => {
    // ResourceEditor checks this and KnowledgePicture's add path does not;
    // the database raises "Invalid article resources" either way.
    const full = Array.from({ length: 50 }, (_, i) => (
      { id: `r${i}`, kind: "link", title: `R${i}`, url: "https://example.test/x" } as KnowledgeResource
    ));
    render(<PatientVideoField value={full} onChange={onChange} />);
    paste("https://youtu.be/dQw4w9WgXcQ");
    addIt();

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/50 attachments and links/i)).toBeTruthy();
  });

  it("cannot be pressed with nothing typed", () => {
    render(<PatientVideoField value={[]} onChange={onChange} />);
    expect(screen.getByRole("button", { name: /add video/i }).hasAttribute("disabled")).toBe(true);
  });
});

describe("what is already attached", () => {
  const AAD: KnowledgeResource = {
    id: "v1", kind: "video", title: "AAD: Laser hair removal preparation — embedded educational video",
    url: "https://www.aad.org/public/cosmetic/hair-removal",
  };
  const TUBE: KnowledgeResource = {
    id: "v2", kind: "video", title: "How it works", url: "https://youtu.be/dQw4w9WgXcQ",
  };

  it("says plainly which ones actually play", () => {
    // The clinic's entry is literally titled "embedded educational video" and
    // is a web page. This line is the only place that becomes visible.
    render(<PatientVideoField value={[AAD, TUBE]} onChange={onChange} />);
    expect(screen.getByText(/not a video it can play/i)).toBeTruthy();
    expect(screen.getByText(/Plays in the patient view/i)).toBeTruthy();
  });

  it("removes only the one asked for", () => {
    render(<PatientVideoField value={[AAD, TUBE]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: `Remove ${TUBE.title}` }));
    const next = applied([AAD, TUBE]);
    expect(next.map((r) => r.id)).toEqual(["v1"]);
  });

  it("leaves pictures and links alone", () => {
    const others: KnowledgeResource[] = [
      { id: "p1", kind: "image", title: "diagram", path: "a/b/c.png" },
      { id: "l1", kind: "link", title: "A paper", url: "https://example.test/paper" },
    ];
    render(<PatientVideoField value={others} onChange={onChange} />);
    // Only videos are listed here; the rest belong to the attachments editor.
    expect(screen.queryByText("diagram")).toBeNull();
    expect(screen.queryByText("A paper")).toBeNull();
  });
});

describe("where it is wired", () => {
  // ArticleEditor cannot be mounted in a test (Radix portal + Supabase +
  // query client), which is why the project's other editor assertions read
  // the source. The same applies here, and this one is the whole point of
  // the component existing.
  it("renders in BOTH editor modes, unlike the attachments editor", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/knowledge/ArticleEditor.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    expect(src).toContain("videoField={<PatientVideoField");
    // The attachments editor and the picture generator stay behind
    // !patientOnly; the video field must not be, because patient-only is the
    // mode the person writing the patient version is in.
    expect(src).toMatch(/\{!patientOnly && !proposal && <ResourceEditor/);
    const videoLine = src.split("\n").find((l) => l.includes("videoField={<PatientVideoField"))!;
    expect(videoLine).not.toContain("patientOnly");
  });

  it("hands the field a functional update, not the captured array", async () => {
    // ResourceEditor's upload handler writes back the array it captured at
    // render. A plain onChange([...value, next]) from the video field would
    // be wiped by an upload finishing a moment later.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/knowledge/ArticleEditor.tsx", "utf8");
    expect(src).toMatch(/onChange=\{\(update\) => setResources\(\(current\) => update\(current\)\)\}/);
  });
});

describe("the slot it is rendered through", () => {
  it("is actually rendered inside the patient section", async () => {
    // PatientSummaryEditor takes the field as a node so it stays ignorant of
    // the article's resources. A prop that is accepted and never rendered
    // would look wired from ArticleEditor's side and show nothing.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/knowledge/PatientSummaryEditor.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    expect(src).toMatch(/videoField\?: React\.ReactNode/);
    expect(src).toContain("{videoField}");
    // Inside the section that carries the patient fields, after the timeline.
    const section = src.slice(src.indexOf("id={PATIENT_SUMMARY_SECTION_ID}"));
    expect(section).toContain("{videoField}");
  });
});
