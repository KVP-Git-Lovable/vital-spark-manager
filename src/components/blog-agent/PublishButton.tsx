import { useEffect, useState } from "react";
import { Globe, Loader2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { gateFor, NEEDS_APPROVAL } from "./gate-for";
import { fetchPublished, liveAddress, publishBlocker, publishToWebsite, removeFromWebsite } from "./publish";
import type { BlogAgentApi } from "./store";
import type { Blog } from "./types";

/** "Publish to Website": greyed out, with the reason shown, until the checks and approval are done. */
export default function PublishButton({ blog, api, size = "default" }: { blog: Blog; api: BlogAgentApi; size?: "default" | "sm" }) {
  const settings = api.state.settings;
  const shared = api.mode === "shared";
  const [live, setLive] = useState<{ slug: string; isLive: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!shared) return;
    let current = true;
    fetchPublished(blog.id).then((r) => current && setLive(r)).catch(() => current && setLive(null));
    return () => {
      current = false;
    };
  }, [blog.id, shared]);

  const gate = gateFor(blog, settings);
  const needApproval = NEEDS_APPROVAL;
  const blocker = publishBlocker({
    status: blog.status,
    needApproval,
    gateReason: gate.ok ? undefined : gate.reasons[0]?.text,
    shared,
    hasDataPicture: blog.pictures.some((p) => p?.src?.startsWith("data:")),
  });
  const isLive = !!live?.isLive;

  const run = async (work: () => Promise<void>, failed: string) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast({ title: failed, description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const publish = () =>
    run(async () => {
      // The database publishes what is saved, so save first.
      const saved = await api.saveBlogNow(blog);
      if (!saved.ok || saved.pending) throw new Error(saved.message ?? "The blog could not be saved.");
      const slug = await publishToWebsite(blog, settings);
      setLive({ slug, isLive: true });
      api.updateBlog(blog.id, { status: "Published", publishedAt: new Date().toISOString(), publishedUrl: liveAddress(slug) });
      toast({ title: "Published to your website", description: liveAddress(slug) });
    }, "Could not publish");

  const remove = () =>
    run(async () => {
      await removeFromWebsite(blog.id);
      setLive((l) => (l ? { ...l, isLive: false } : l));
      if (blog.status === "Published") api.updateBlog(blog.id, { status: needApproval ? "Approved" : "Ready", publishedAt: undefined, publishedUrl: undefined });
      toast({ title: "Removed from your website" });
    }, "Could not remove it");

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {isLive && live && (
          <>
            <a href={liveAddress(live.slug)} target="_blank" rel="noreferrer" className="text-xs underline">View on website</a>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" size={size} variant="outline" disabled={busy}>Remove from website</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove this blog from the website?</AlertDialogTitle>
                  <AlertDialogDescription>Visitors will no longer see it. It stays in the Blog Agent and can be published again.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep it online</AlertDialogCancel>
                  <AlertDialogAction onClick={remove}>Remove</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" size={size} className="gap-2" disabled={busy || !!blocker} data-testid="publish-to-website">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
              {isLive ? "Update website" : "Publish to Website"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{isLive ? "Update the public blog?" : "Publish to your public website?"}</AlertDialogTitle>
              <AlertDialogDescription>
                "{blog.title || "Untitled blog"}" will be visible to everyone on theskinclinic.org.in/blog as soon as you confirm.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Not yet</AlertDialogCancel>
              <AlertDialogAction onClick={publish}>{isLive ? "Update" : "Publish"}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {blocker && <p className="max-w-sm text-right text-xs text-muted-foreground" data-testid="publish-blocker">{blocker}</p>}
    </div>
  );
}
