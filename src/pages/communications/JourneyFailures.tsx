/**
 * Status code failures - who a journey could not reach, and what to do next.
 *
 * Each tab is one reason, because the answer differs completely by reason and
 * lumping them together invites the wrong action:
 *
 *  - 63049 is Meta's per-user marketing cap and clears by itself, so these are
 *    worth resending - but only after 24 hours, which is why this tab is the
 *    one with Schedule retry.
 *  - 63024 (paused template) and 63032 (banned account) are about the clinic's
 *    own sender, not the patient. Waiting changes nothing, so there is no
 *    schedule here; somebody has to fix the template or the account first.
 *  - Rate-limited means the gateway was busy. Nothing is wrong at all.
 */
import { Link, useParams, useSearchParams } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import StatusCodeFailuresTable, {
  type FailureTab,
} from "@/components/communications/journey/StatusCodeFailuresTable";

const TABS: { key: FailureTab; label: string; hint: string }[] = [
  {
    key: "63049",
    label: "63049 — Blocked by Meta",
    hint: "Meta would not deliver this marketing message. It is a per-person limit counted across every business that messages them, and it clears by itself - so use Schedule retry: Meta only allows a resend 24 hours after the failure, and sending sooner usually fails again.",
  },
  {
    key: "63024",
    label: "63024 — Template paused",
    hint: "Meta paused this template because its quality rating dropped. Resending will not help until the template is fixed or replaced in the WhatsApp templates screen.",
  },
  {
    key: "63032",
    label: "63032 — Account banned by Meta",
    hint: "Meta has restricted the clinic's sending account. This is not about the patient and no retry will clear it - it needs Twilio or Meta support.",
  },
  {
    key: "rate",
    label: "Rate-limited",
    hint: "The gateway was asked for too much at once. Nothing is wrong with the message or the patient, and these can simply be sent again.",
  },
];

export default function JourneyFailures() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();

  const requested = params.get("tab");
  const tab: FailureTab = TABS.some((t) => t.key === requested)
    ? (requested as FailureTab)
    : "63049";
  const current = TABS.find((t) => t.key === tab)!;

  const { data: journey } = useQuery({
    queryKey: ["comms-journey-name", id],
    enabled: !!id,
    queryFn: async () =>
      (
        await supabase
          .from("comms_journeys")
          .select("name")
          .eq("id", id!)
          .maybeSingle()
      ).data,
  });

  return (
    <div className="space-y-4">
      <div>
        <Link
          to={`/communications/journeys/${id}/analytics`}
          className="mb-2 inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> Analytics
        </Link>
        <h1 className="page-title flex items-center gap-2">
          {tab === "rate" ? (
            <AlertTriangle className="h-6 w-6 text-warning" />
          ) : (
            <ShieldAlert className="h-6 w-6 text-destructive" />
          )}
          Status code failures{journey?.name ? ` — ${journey.name}` : ""}
        </h1>
        <p className="page-subtitle">
          Messages that did not send, and the retries waiting to go out
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <p className="text-sm text-muted-foreground">{current.hint}</p>

      {id && <StatusCodeFailuresTable journeyId={id} tab={tab} />}
    </div>
  );
}
