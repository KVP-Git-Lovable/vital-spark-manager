import { describe, it, expect } from "vitest";
import {
  explainTwilioError, handoutBody, HANDOUT_TEMPLATE_BODY, handoutMediaPath,
  handoutSessionParams, handoutTemplateParams, isWithinServiceWindow,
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

const PREFIX = "https://x.supabase.co/storage/v1/object/public/handouts/";

describe("outside it", () => {
  it("sends the approved template with the PDF's PATH as the third variable", () => {
    // The path, not the whole URL. Twilio supports a variable in a media URL
    // only after the domain - its own example is www.twilio.com/images/{{1}} -
    // so the approved template holds the bucket address itself and this fills
    // in the rest. A template built around a bare {{3}} standing for the whole
    // URL is the shape Meta rejects.
    const p = handoutTemplateParams("+919876543210", "+14155238886", "HX123", "a1/kn.pdf", "Priya Shetty", "Laser Toning Treatment");
    expect(p.get("ContentSid")).toBe("HX123");
    expect(JSON.parse(p.get("ContentVariables") as string)).toEqual({
      "1": "Priya", "2": "Laser Toning Treatment", "3": "a1/kn.pdf",
    });
  });

  it("never puts a whole URL in the variable", () => {
    const vars = JSON.parse(
      handoutTemplateParams("+91987", "+1415", "HX1", handoutMediaPath(PDF, PREFIX) as string, "Priya", "Peel")
        .get("ContentVariables") as string,
    );
    expect(vars["3"]).toBe("a1/kn.pdf");
    expect(vars["3"]).not.toContain("https://");
  });

  it("carries no MediaUrl, because a template outside the window cannot take one", () => {
    const p = handoutTemplateParams("+919876543210", "+14155238886", "HX123", "a1/kn.pdf", "Priya", "Peel");
    expect(p.get("MediaUrl")).toBeNull();
  });
});

describe("the path handed to the template", () => {
  it("is what is left after the bucket's own address", () => {
    expect(handoutMediaPath(PDF, PREFIX)).toBe("a1/kn.pdf");
  });

  it("refuses a URL from anywhere else", () => {
    expect(handoutMediaPath("https://evil.example/x.pdf", PREFIX)).toBeNull();
    expect(handoutMediaPath("https://x.supabase.co/storage/v1/object/public/photos/a.pdf", PREFIX)).toBeNull();
  });

  it("refuses anything that would climb out of the bucket or re-introduce a host", () => {
    for (const bad of ["../private/x.pdf", "a1/../../x.pdf", "https://evil.example/x.pdf", "/a1/kn.pdf"]) {
      expect(handoutMediaPath(PREFIX + bad, PREFIX), bad).toBeNull();
    }
  });

  it("refuses an empty path, which would send the bucket root", () => {
    expect(handoutMediaPath(PREFIX, PREFIX)).toBeNull();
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

  it("reads the same whether or not the patient wrote recently", () => {
    // Inside the 24-hour window the clinic sends a free-form message; outside
    // it, the approved template. Same patient, same sheet - so the same words.
    // Nothing else compares them: the template lives at Meta.
    expect(handoutBody("Priya Shetty", "Hydrafacial")).toBe(
      HANDOUT_TEMPLATE_BODY.replace("{{1}}", "Priya").replace("{{2}}", "Hydrafacial"),
    );
  });

  it("neither starts nor ends with a variable, which WhatsApp refuses", () => {
    expect(HANDOUT_TEMPLATE_BODY.startsWith("{{")).toBe(false);
    expect(HANDOUT_TEMPLATE_BODY.trimEnd().endsWith("}}")).toBe(false);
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
