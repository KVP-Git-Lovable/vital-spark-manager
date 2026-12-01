import { articleResources, type KnowledgeResource } from "@/lib/knowledge";
import { embeddableVideo } from "@/lib/videoEmbed";

/**
 * What an article's resources actually are, decided once.
 *
 * This lived inside the viewer's Media section, which was fine while only
 * one thing read it. The tab bar needs the same answer - whether to offer a
 * Videos tab at all - and a tab bar with its own idea of "has videos" is how
 * you get a tab that opens on nothing.
 *
 * The distinction that does the work: most of the clinic's "video" resources
 * are not videos. All three published articles file an American Academy of
 * Dermatology WEB PAGE under kind: "video" - one of them titled "embedded
 * educational video" - and a page cannot be played. It is a link, it has
 * always rendered as a link, and nothing about that is visible from the
 * resource list.
 */
export interface PatientMedia {
  /** Pictures with something to fetch. */
  pictures: KnowledgeResource[];
  /** Videos that will actually play: an uploaded file, or an embeddable URL. */
  videos: KnowledgeResource[];
  /** Everything else worth offering, as further reading. */
  links: KnowledgeResource[];
}

export function splitPatientMedia(resources: unknown): PatientMedia {
  const pictures: KnowledgeResource[] = [];
  const videos: KnowledgeResource[] = [];
  const links: KnowledgeResource[] = [];

  // One pass, not three filters: deciding each resource once means none can
  // be shown twice, or silently dropped by two conditions that disagree.
  for (const r of articleResources(resources)) {
    if (r.kind === "image" && (r.path || r.url)) pictures.push(r);
    else if (r.kind === "video" && (r.path || embeddableVideo(r.url))) videos.push(r);
    else if (r.url) links.push(r);
  }

  return { pictures, videos, links };
}
