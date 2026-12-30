// "Publish to Website": the public copy of a blog, which theskinclinic.org.in reads from the database.
import { supabase } from "@/integrations/supabase/client";
import { findLinks } from "./links";
import { wordCount } from "./seo";
import type { AgentSettings, Blog } from "./types";

export const WEBSITE_URL = "https://theskinclinic.org.in";
export const liveAddress = (slug: string) => `${WEBSITE_URL}/blog/${slug}`;

const SIGNED_OFF = ["Approved", "Ready", "Published"];

/** Everything of a blog that a visitor would see. */
const publicContent = (b: Blog) =>
  JSON.stringify([b.title, b.intro, b.sections, b.faq, b.pictures.map((p) => [p?.src, p?.alt]), b.seo.title, b.seo.description, b.seo.slug, b.noLink]);

/**
 * Changing what visitors would see takes a signed-off blog back to Draft, so the change is checked
 * and approved again. The copy already on the website stays as it was until it is published again.
 */
export function withEditReset(before: Blog, after: Blog): Blog {
  if (after.status !== before.status || !SIGNED_OFF.includes(before.status)) return after;
  if (publicContent(before) === publicContent(after)) return after;
  return { ...after, status: "Draft", approvedAt: undefined };
}

/** Why a blog cannot be published yet, or null when it can. */
export function publishBlocker(i: { status: Blog["status"]; needApproval: boolean; gateReason?: string; shared: boolean; hasDataPicture: boolean }): string | null {
  if (!i.shared) return "The shared database is not connected, so nothing can be published.";
  if (i.gateReason) return i.gateReason;
  if (i.status === "Draft") return i.needApproval ? "Send it for approval and have it approved first (step 3)." : "Mark it as ready first (step 3).";
  if (i.status === "In Review") return "It is waiting for approval (step 3).";
  if (i.status === "Ready" && i.needApproval) return "It has to be approved first (step 3).";
  if (i.hasDataPicture) return "A picture is only saved on this computer. Choose it again, then publish.";
  return null;
}

/** What is worked out on screen; the text and pictures are read from the saved blog by the database. */
export function publishExtras(b: Blog, settings: AgentSettings) {
  const firstPara = b.intro.split(/\n\s*\n/).find((p) => p.trim()) ?? "";
  return {
    category: settings.types.find((t) => t.id === b.type)?.name ?? "",
    author: settings.profile?.name ?? "",
    excerpt: (b.seo.description || firstPara).replace(/\*\*/g, "").trim().slice(0, 220),
    links: findLinks(b, settings)
      .filter((l) => !l.removed)
      .map((l) => ({ term: l.phrase, to: l.to })),
    reading_minutes: Math.max(1, Math.round(wordCount(b) / 200)),
  };
}

// The new table and functions are not in the generated database types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export async function fetchPublished(blogId: string): Promise<{ slug: string; isLive: boolean } | null> {
  const { data, error } = await db.from("blog_published").select("slug, is_live").eq("blog_id", blogId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { slug: data.slug, isLive: data.is_live } : null;
}

export async function publishToWebsite(b: Blog, settings: AgentSettings): Promise<string> {
  const { data, error } = await db.rpc("publish_blog_to_website", { _blog_id: b.id, _extra: publishExtras(b, settings) });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function removeFromWebsite(blogId: string): Promise<void> {
  const { error } = await db.rpc("unpublish_blog_from_website", { _blog_id: blogId });
  if (error) throw new Error(error.message);
}
