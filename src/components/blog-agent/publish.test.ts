import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { publishBlocker, withEditReset } from "./publish";
import type { Blog } from "./types";

const blog = { id: "1", title: "A", intro: "B", sections: [], faq: [], pictures: [], seo: { title: "", description: "", slug: "", keyword: "" }, noLink: {}, status: "Approved", approvedAt: "x" } as unknown as Blog;

describe("publishBlocker", () => {
  const ok = { status: "Approved" as const, needApproval: true, shared: true, hasDataPicture: false };
  it("allows an approved blog", () => expect(publishBlocker(ok)).toBeNull());
  it.each(["Draft", "In Review", "Ready"] as const)("refuses %s when approval is needed", (status) => expect(publishBlocker({ ...ok, status })).toBeTruthy());
  it("allows Ready when no approval is needed", () => expect(publishBlocker({ ...ok, status: "Ready", needApproval: false })).toBeNull());
  it("shows the failed check first", () => expect(publishBlocker({ ...ok, gateReason: "Score too low" })).toBe("Score too low"));
});

describe("withEditReset", () => {
  it("sends an edited approved blog back to Draft", () => expect(withEditReset(blog, { ...blog, title: "C" })).toMatchObject({ status: "Draft", approvedAt: undefined }));
  it("leaves it alone when nothing visible changed", () => expect(withEditReset(blog, { ...blog, date: "2027-01-01" }).status).toBe("Approved"));
  it("keeps a status change that was asked for", () => expect(withEditReset(blog, { ...blog, status: "Published" }).status).toBe("Published"));
});
