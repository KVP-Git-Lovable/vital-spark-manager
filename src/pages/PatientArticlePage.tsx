import { useNavigate, useParams, useSearchParams } from "@/lib/router-compat";
import { PatientVersion } from "@/components/knowledge/PatientVersion";
import { patientVersionUrl } from "@/lib/knowledge";

/**
 * The patient version of a knowledge article, on its own page.
 *
 * It used to be a dialog forced to h-[100dvh] w-screen on top of the procedure
 * dialog - a page in everything but address. That meant it could not be left
 * open beside the consult, could not be reopened, and could not be put on a
 * second screen. This is the same thing with a URL.
 *
 * ── Why it sits outside AppLayout ──
 *
 * The doctor turns the monitor round. A sidebar listing Billing, Expenses,
 * Leave Management and twenty other clinic tools is not what should be facing
 * a patient, so this route is registered beside the portal's rather than
 * inside the staff shell.
 *
 * ── But it is still staff-only ──
 *
 * Clinic data is staff-only at the database: every RLS-enabled table carries
 * the RESTRICTIVE signed_in_must_be_staff policy, so an anonymous visitor on
 * this URL would get a page with nothing in it anyway. ProtectedRoute makes
 * that honest - and gives the loading state the shared AppLoadingScreen rather
 * than a white page, which is the rule for anything that waits on sign-in.
 *
 * ── Nothing but plumbing ──
 *
 * The screen itself is PatientVersion, because it is also opened in place
 * inside the Lovable editor's preview panel, where a new tab cannot carry the
 * sign-in. That used to be a different component with a smaller header, and
 * the language dropdown and Send on WhatsApp silently went missing there. One
 * component, two ways in, is what stops that happening again.
 */
export default function PatientArticlePage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  /** Who is in the room, so the sheet can be sent to them. */
  const patientId = params.get("patient")?.trim() || undefined;

  return (
    <PatientVersion
      articleId={id ?? ""}
      /** The booked service, so the heading is the name the patient recognises. */
      serviceName={params.get("service")?.trim() || undefined}
      patientId={patientId}
      /* A page has an address: picking another article navigates, so the
         doctor can go back to the first one and a reload shows what is on
         screen. */
      onPickArticle={(a) => navigate(patientVersionUrl(a, patientId))}
    />
  );
}
