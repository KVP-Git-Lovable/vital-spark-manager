import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { explainTwilioError, fillTemplateBody, normalizeTestNumber } from "../../supabase/functions/_shared/comms-template-test";

describe("template test send", () => {
  it("accepts international numbers and tidies spaces", () => {
    expect(normalizeTestNumber("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeTestNumber("+14155550123")).toBe("+14155550123");
  });
  it("rejects numbers without a country code or too short", () => {
    expect(normalizeTestNumber("9876543210")).toBeNull();
    expect(normalizeTestNumber("+123")).toBeNull();
    expect(normalizeTestNumber("")).toBeNull();
  });
  it("fills the variables into the text", () => {
    expect(fillTemplateBody("Hi {{1}}, see you at {{2}}", { "1": "Asha", "2": "5 PM" })).toBe("Hi Asha, see you at 5 PM");
  });
  it("explains known delivery failures and falls back to Twilio's words", () => {
    expect(explainTwilioError(null, null)).toBeNull();
    expect(explainTwilioError("63049", null)).toContain("marketing");
    expect(explainTwilioError("63012", null)).toContain("internal error");
    expect(explainTwilioError("99999", "Something odd")).toBe("Something odd (error 99999)");
  });
  it("is wired: eye icon, route file and send-test action", () => {
    expect(readFileSync("src/pages/communications/WhatsAppTemplates.tsx", "utf8")).toContain("/communications/whatsapp/template/${t.id}");
    expect(readFileSync("src/routes/_app/communications/whatsapp/template/$id.tsx", "utf8")).toContain("WhatsAppTemplateDetail");
    expect(readFileSync("src/routeTree.gen.ts", "utf8")).toContain("/communications/whatsapp/template/$id");
    const fn = readFileSync("supabase/functions/comms-whatsapp-templates/index.ts", "utf8");
    expect(fn).toContain('action === "send-test"');
    expect(fn).toContain("not approved yet");
    expect(fn).toContain("comms_whatsapp_opt_outs");
  });
});
