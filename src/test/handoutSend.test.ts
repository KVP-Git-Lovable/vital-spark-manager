import { describe, it, expect } from "vitest";
import {
  explainTwilioError, handoutBody, handoutSessionParams, handoutTemplateParams,
  isWithinServiceWindow,
} from "../../supabase/functions/send-handout-whatsapp/template";

/**
 * Sending a treatment handout to a patient's WhatsApp.
 *
 * The parameters are the thing worth testing without Twilio in the room: a
 * missing whatsapp: prefix, or a ContentVariables key that does not match the
 * approved template, fails at Meta with a number and no explanation, usually
 * in front of a patient who is waiting for the sheet.
 */

const PDF = "https://x.supabase.co/storage/v1/object/public/handouts/a1/kn.pdf";

describe("inside the 24-hour window", () => {
  it("attaches the PDF to an ordinary message", () => {
    const p = handoutSessionParams("+919876543210", "+14155238886", PDF, "Priya Shetty", "Laser Toning Treatment");
    expect(p.get("MediaUrl")).toBe(PDF);
    expect(p.get("ContentSid")).toBeNull();
    expect(p.get("Body")).toContain("Laser Toning Treatment");
  });

  it("prefixes both numbers, which is what Twilio refuses without", () => {
    const p = handoutSessionParams("+919876543210", "+14155238886", PDF, "Priya", "Peel");
    expect(p.get("To")).toBe("whatsapp:+919876543210");
    expect(p.get("From")).toBe("whatsapp:+14155238886");
  });

  it("does not prefix a number that is already prefixed", () => {
    const p = handoutSessionParams("whatsapp:+919876543210", "whatsapp:+14155238886", PDF, "Priya", "Peel");
    expect(p.get("To")).toBe("whatsapp:+919876543210");
    expect(p.get("From")).toBe("whatsapp:+14155238886");
  });
});

describe("outside it", () => {
  it("sends the approved template with the PDF as the third variable", () => {
    const p = handoutTemplateParams("+919876543210", "+14155238886", "HX123", PDF, "Priya Shetty", "Laser Toning Treatment");
    expect(p.get("ContentSid")).toBe("HX123");
    expect(JSON.parse(p.get("ContentVariables") as string)).toEqual({
      "1": "Priya", "2": "Laser Toning Treatment", "3": PDF,
    });
  });

  it("carries no MediaUrl, because a template outside the window cannot take one", () => {
    const p = handoutTemplateParams("+919876543210", "+14155238886", "HX123", PDF, "Priya", "Peel");
    expect(p.get("MediaUrl")).toBeNull();
  });
});

describe("the patient's name", () => {
  it("uses the first name only, which is how the clinic speaks to people", () => {
    expect(handoutBody("Priya Shetty", "Peel")).toContain("Hello Priya,");
    expect(handoutBody("Priya Shetty", "Peel")).not.toContain("Shetty");
  });

  it("does not greet an empty name with a comma and nothing else", () => {
    expect(handoutBody("", "Peel")).toContain("Hello there,");
    expect(handoutBody("   ", "Peel")).toContain("Hello there,");
  });

  it("uses the same first name in the template variables", () => {
    const p = handoutTemplateParams("+91987", "+1415", "HX1", PDF, "  Anitha  Rao ", "Peel");
    expect(JSON.parse(p.get("ContentVariables") as string)["1"]).toBe("Anitha");
  });
});

describe("the 24-hour window", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("is open for a message sent an hour ago", () => {
    expect(isWithinServiceWindow("2026-12-03T11:00:00Z", now)).toBe(true);
  });

  it("is shut for one sent 25 hours ago", () => {
    expect(isWithinServiceWindow("2026-12-02T11:00:00Z", now)).toBe(false);
  });

  it("is shut when the patient has never written", () => {
    expect(isWithinServiceWindow(null, now)).toBe(false);
    expect(isWithinServiceWindow(undefined, now)).toBe(false);
  });

  it("is shut on a timestamp that is not one", () => {
    expect(isWithinServiceWindow("not a date", now)).toBe(false);
  });
});

describe("Twilio's numbers, in words a receptionist can act on", () => {
  it("explains the one that will actually happen", () => {
    // 63016: no session, and no approved template to fall back to.
    expect(explainTwilioError(63016, "raw")).toContain("has not messaged the clinic");
  });

  it("explains a template deleted at Meta", () => {
    expect(explainTwilioError(20404, "raw")).toContain("no longer exists");
  });

  it("explains a rejected attachment", () => {
    expect(explainTwilioError(63024, "raw")).toContain("attachment");
  });

  it("passes an unknown code's own message through rather than inventing one", () => {
    expect(explainTwilioError(12345, "Twilio said something specific")).toBe("Twilio said something specific");
    expect(explainTwilioError(null, "Twilio said something specific")).toBe("Twilio said something specific");
  });
});
