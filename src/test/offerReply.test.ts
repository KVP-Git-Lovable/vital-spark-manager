import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCampaignCategory, isFirstReplyToMarketing, marketingReplyText, mentionsOffer } from "../../supabase/functions/_shared/marketing-reply";

const now = new Date("2026-12-11T10:00:00Z");
describe("fixed reply to template replies and offer messages", () => {
  it("uses the standard wording with the clinic phone numbers", () => {
    expect(marketingReplyText("+91 96201 23030 / +91 63607 53030")).toBe(
      "Thank you for your reply. If you would like to know more about the offer, please call us at +91 96201 23030 / +91 63607 53030.",
    );
  });
  it("covers Marketing and Utility templates but not Authentication", () => {
    expect(isCampaignCategory("MARKETING")).toBe(true);
    expect(isCampaignCategory("utility")).toBe(true);
    expect(isCampaignCategory("AUTHENTICATION")).toBe(false);
  });
  it("answers only the first reply inside 7 days", () => {
    expect(isFirstReplyToMarketing("2026-12-10T10:00:00Z", 0, now)).toBe(true);
    expect(isFirstReplyToMarketing("2026-12-10T10:00:00Z", 1, now)).toBe(false);
    expect(isFirstReplyToMarketing("2026-12-01T10:00:00Z", 0, now)).toBe(false);
    expect(isFirstReplyToMarketing(null, 0, now)).toBe(false);
  });
  it.each([
    "I want to book a consultation for my birthday month",
    "Is the birthday offer still valid?",
    "Any discount on Hydrafacial?",
    "how to get this coupon",
    "Is there 10% off",
  ])("offer message matches: %s", (t) => expect(mentionsOffer(t)).toBe(true));
  it.each([
    "Book an appointment tomorrow",
    "I want to cancel my appointment",
    "How to deal with acne scars",
    "Send my invoice",
    "1",
  ])("normal message does not match: %s", (t) => expect(mentionsOffer(t)).toBe(false));
  it("runs in the webhook before the fixed clinic-call reply, and skips appointment buttons", () => {
    const src = readFileSync("supabase/functions/whatsapp-webhook/index.ts", "utf8");
    const at = src.indexOf("done_offer_reply");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(src.indexOf("done_fixed_reply"));
    expect(src).toContain("!!patient && mentionsOffer(userBody)");
    expect(src).toContain("Appointment buttons (Confirm / Modify / Cancel)");
  });
});
