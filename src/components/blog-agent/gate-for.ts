// The Ready check for one blog, gathered in one place for the editor and the publish button.
import { openReviewFindings, readyGate, wasReviewed } from "./gate";
import { picturesToReview } from "./pictures";
import { reviewerOn } from "./policy";
import { qualityItems } from "./quality";
import { blogText, safetyChecks } from "./safety";
import { readiness } from "./seo";
import type { AgentSettings, Blog } from "./types";

/** A blog reaches the public website only after its checks and an approval, whatever the settings say. */
export const NEEDS_APPROVAL: boolean = true;

export function gateFor(blog: Blog, settings: AgentSettings) {
  const ready = readiness(blog, settings);
  return readyGate({
    problems: ready.problems,
    score: ready.score,
    targetScore: settings.targetScore,
    redWriting: qualityItems(blog, settings).filter((q) => q.level === "red").map((q) => q.title),
    safetyBad: safetyChecks(blog, settings.profile).filter((c) => c.level === "bad").map((c) => c.text),
    picturesToReview: picturesToReview(blog),
    reviewerOn: reviewerOn(settings),
    reviewed: wasReviewed(blog.checks),
    openFindings: openReviewFindings(blog.checks, blogText(blog)).length,
  });
}
