import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Quote, Trash2, Upload, Video } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { embeddableVideo } from "@/lib/videoEmbed";
import { useAuth } from "@/hooks/useAuth";

/**
 * Testimonials, recorded with the patient they belong to.
 *
 * This is deliberately the ONLY place one can be created. Entering a
 * testimonial means somebody sat with the patient, took their words, and
 * attached the picture and video the patient agreed to give - so the act of
 * entering it is the consent event, and it belongs on the patient's own record
 * rather than in a marketing screen where nobody can see whose words they are.
 *
 * Nothing is shown anywhere until Published is switched on. A testimonial is
 * typed in one sitting and is often half-finished.
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

interface Row {
  id: string;
  service_id: string | null;
  statement: string;
  photo_url: string | null;
  video_url: string | null;
  is_published: boolean;
  sort_order: number;
  created_at: string;
  recorded_by_name: string | null;
}

const blank = {
  id: "", service_id: "", statement: "", photo_url: "", video_url: "",
  is_published: false, sort_order: 0,
};

export function PatientTestimonialTab({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const { isAdmin, user } = useAuth();
  const [editing, setEditing] = useState<typeof blank | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["patient-testimonials", patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patient_testimonials")
        .select("id,service_id,statement,photo_url,video_url,is_published,sort_order,created_at,recorded_by_name")
        .eq("patient_id", patientId)
        .order("sort_order")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const { data: services = [] } = useQuery({
    queryKey: ["services-for-testimonial"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("services").select("id,name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const save = useMutation({
    mutationFn: async (form: typeof blank) => {
      const statement = form.statement.trim();
      if (!statement) throw new Error("A testimonial needs the patient's own words.");
      // Checked before saving, not at render: a clinic pasting a Drive link
      // should hear about it now rather than find an empty player later.
      if (form.video_url.trim() && !embeddableVideo(form.video_url.trim())) {
        throw new Error("That video link will not play. Use a YouTube or Vimeo address.");
      }

      const payload = {
        patient_id: patientId,
        service_id: form.service_id || null,
        statement,
        photo_url: form.photo_url.trim() || null,
        video_url: form.video_url.trim() || null,
        is_published: form.is_published,
        sort_order: Number(form.sort_order) || 0,
        updated_at: new Date().toISOString(),
      };

      const { error } = form.id
        ? await supabase.from("patient_testimonials").update(payload).eq("id", form.id)
        : await supabase.from("patient_testimonials").insert({
            ...payload, recorded_by: user?.id ?? null,
            recorded_by_name: user?.user_metadata?.full_name ?? user?.email ?? null,
          });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Testimonial saved");
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ["patient-testimonials", patientId] });
      void qc.invalidateQueries({ queryKey: ["service-testimonials"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save the testimonial"),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("patient_testimonials").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Testimonial deleted");
      void qc.invalidateQueries({ queryKey: ["patient-testimonials", patientId] });
      void qc.invalidateQueries({ queryKey: ["service-testimonials"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete the testimonial"),
  });

  const uploadPhoto = async (file: File) => {
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const path = `${patientId}/testimonial-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("patient-photos").upload(path, file);
      if (error) throw error;
      const url = `${SUPABASE_URL}/storage/v1/object/public/patient-photos/${path}`;
      setEditing((current) => (current ? { ...current, photo_url: url } : current));
      toast.success("Picture attached");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not upload the picture");
    } finally {
      setUploading(false);
    }
  };

  const serviceName = (id: string | null) => services.find((s) => s.id === id)?.name ?? null;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Quote className="h-4 w-4 text-primary" aria-hidden /> Testimonials
            <Badge variant="secondary">{rows.length}</Badge>
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Recorded with the patient. Published ones appear on the service's Patient Recommendation panel.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditing({ ...blank })}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Add testimonial
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading testimonials…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No testimonial recorded for this patient yet.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.id} className="stat-card min-w-0 p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={row.is_published ? "default" : "secondary"} className="text-[10px]">
                    {row.is_published ? "Published" : "Draft"}
                  </Badge>
                  {serviceName(row.service_id) && (
                    <Badge variant="outline" className="max-w-[12rem] truncate text-[10px]">
                      {serviceName(row.service_id)}
                    </Badge>
                  )}
                  {row.video_url && <Badge variant="outline" className="text-[10px]">Video</Badge>}
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit testimonial"
                    onClick={() => setEditing({
                      id: row.id, service_id: row.service_id ?? "", statement: row.statement,
                      photo_url: row.photo_url ?? "", video_url: row.video_url ?? "",
                      is_published: row.is_published, sort_order: row.sort_order,
                    })}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                  {isAdmin && (
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                      aria-label="Delete testimonial"
                      onClick={() => { if (window.confirm("Delete this testimonial?")) remove.mutate(row.id); }}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                </span>
              </div>
              <blockquote className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]">{row.statement}</blockquote>
              {row.photo_url && (
                <img src={row.photo_url} alt="" className="mt-3 max-h-40 w-full rounded-lg object-cover" loading="lazy" />
              )}
              {row.recorded_by_name && (
                <p className="mt-2 text-[11px] text-muted-foreground">Recorded by {row.recorded_by_name}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(next) => { if (!next) setEditing(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Edit testimonial" : "Add testimonial"}</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="t-statement">The patient's own words</Label>
                <Textarea id="t-statement" rows={5} value={editing.statement}
                  placeholder="What the patient said about their treatment"
                  onChange={(e) => setEditing({ ...editing, statement: e.target.value })} />
              </div>

              <div className="space-y-1.5">
                <Label>Which service it is about</Label>
                <SearchableSelect
                  value={editing.service_id}
                  onChange={(v) => setEditing({ ...editing, service_id: v })}
                  options={services.map((s) => ({ id: s.id, name: s.name }))}
                  placeholder="General — about the clinic"
                />
                <p className="text-[11px] text-muted-foreground">
                  Choosing one makes this appear on that service's Patient Recommendation panel.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="t-video">Video link</Label>
                <Input id="t-video" value={editing.video_url} placeholder="YouTube or Vimeo address"
                  onChange={(e) => setEditing({ ...editing, video_url: e.target.value })} />
              </div>

              <div className="space-y-1.5">
                <Label>Picture</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={uploading} asChild>
                    <label className="cursor-pointer">
                      <Upload className="mr-1.5 h-4 w-4" aria-hidden />
                      {uploading ? "Uploading…" : editing.photo_url ? "Replace picture" : "Attach picture"}
                      <input type="file" accept="image/*" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(f); }} />
                    </label>
                  </Button>
                  {editing.photo_url && (
                    <Button type="button" variant="ghost" size="sm"
                      onClick={() => setEditing({ ...editing, photo_url: "" })}>Remove</Button>
                  )}
                </div>
                {editing.photo_url && (
                  <img src={editing.photo_url} alt="" className="mt-2 max-h-40 rounded-lg object-cover" />
                )}
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="min-w-0 pr-3">
                  <Label htmlFor="t-published" className="text-sm">Published</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Off until you turn it on. Nothing is shown anywhere while this is off.
                  </p>
                </div>
                <Switch id="t-published" checked={editing.is_published}
                  onCheckedChange={(v) => setEditing({ ...editing, is_published: v })} />
              </div>

              {editing.video_url.trim() && !embeddableVideo(editing.video_url.trim()) && (
                <p className="text-xs text-warning">
                  <Video className="mr-1 inline h-3.5 w-3.5" aria-hidden />
                  That link will not play. Use a YouTube or Vimeo address.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={save.isPending || !editing?.statement.trim()}
              onClick={() => editing && save.mutate(editing)}>
              {save.isPending ? "Saving…" : "Save testimonial"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
