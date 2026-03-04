import { REVIEW_CAP_PER_PR } from "@/lib/github/fetch-impact-data";
import type { ImpactMethodDefinition } from "@/lib/impact/types";

export function createMethodDefinition(): ImpactMethodDefinition {
  return {
    windowDays: 90,
    weights: {
      delivery: 0.5,
      leverage: 0.3,
      quality: 0.2,
    },
    normalization:
      "For each pillar, normalize by log1p(raw) / log1p(maxRaw). If maxRaw is 0, normalized score is 0.",
    balanceFactor:
      "Base score is multiplied by 0.85 + 0.15 * normalized entropy across Delivery/Leverage/Quality shares.",
    qualitySignals:
      "Quality uses bugfix bonus and revert penalty only: max(0, bugfixCount - 1.2*revertCount).",
    exclusions: [
      "Self-reviews are excluded from leverage scoring.",
      "No LOC or raw commit-count vanity metrics.",
      "Issue/comment signals are excluded by default in v1.",
      "changes_requested-on-own-PR penalties are intentionally excluded.",
    ],
    reviewCapPerPR: REVIEW_CAP_PER_PR,
  };
}
