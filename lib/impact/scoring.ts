import type {
  EngineerAggregate,
  EngineerImpact,
  ImpactComputeInput,
  ImpactComputeResult,
  RawPullRequestEvent,
  RawReviewEvent,
  ReviewState,
  TopPRContribution,
  TopReviewContribution,
} from "./types";

const DELIVERY_WEIGHT = 0.5;
const LEVERAGE_WEIGHT = 0.3;
const QUALITY_WEIGHT = 0.2;
const BALANCE_FLOOR = 0.85;
const BALANCE_SPREAD = 0.15;
const EPSILON = 1e-9;

const BUGFIX_REGEX = /\b(bug|fix|regression|hotfix)\b/i;
const REVERT_REGEX = /\brevert\b/i;

const REVIEW_STATE_WEIGHTS: Record<Exclude<ReviewState, null>, number> = {
  APPROVED: 1.0,
  CHANGES_REQUESTED: 1.1,
  COMMENTED: 0.7,
  DISMISSED: 0,
  PENDING: 0,
};

interface MutableEngineerAggregate extends EngineerAggregate {
  reviewedAuthors: Set<string>;
  reviewBasePoints: number;
  prContributions: TopPRContribution[];
  reviewContributions: TopReviewContribution[];
  weeklyMap: Map<string, { deliveryRaw: number; leverageRaw: number; qualityRaw: number }>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toWeekStartIso(dateString: string): string {
  const date = new Date(dateString);
  const utcDate = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = utcDate.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  utcDate.setUTCDate(utcDate.getUTCDate() + delta);
  return utcDate.toISOString().slice(0, 10);
}

function getOrCreateWeekBucket(
  aggregate: MutableEngineerAggregate,
  weekStart: string,
): { deliveryRaw: number; leverageRaw: number; qualityRaw: number } {
  const existing = aggregate.weeklyMap.get(weekStart);
  if (existing) {
    return existing;
  }

  const created = { deliveryRaw: 0, leverageRaw: 0, qualityRaw: 0 };
  aggregate.weeklyMap.set(weekStart, created);
  return created;
}

function scoreDelivery(pr: RawPullRequestEvent): number {
  const sizeScore =
    Math.min(Math.log1p(pr.changedFiles), Math.log1p(40)) / Math.log1p(40);
  const diffScore =
    Math.min(Math.log1p(pr.additions + pr.deletions), Math.log1p(2500)) /
    Math.log1p(2500);
  const issueScore = Math.min(pr.closingIssuesCount, 3) / 3;
  return 0.55 * sizeScore + 0.3 * diffScore + 0.15 * issueScore;
}

function scoreReview(review: RawReviewEvent): number {
  if (!review.state) {
    return 0;
  }
  const stateWeight = REVIEW_STATE_WEIGHTS[review.state] ?? 0;
  if (stateWeight <= 0) {
    return 0;
  }
  const substance =
    Math.min(Math.log1p(1 + review.commentCount), Math.log1p(6)) / Math.log1p(6);
  return stateWeight * (0.65 + 0.35 * substance);
}

function isBugfix(pr: RawPullRequestEvent): boolean {
  if (BUGFIX_REGEX.test(pr.title)) {
    return true;
  }
  return pr.labels.some((label) => BUGFIX_REGEX.test(label));
}

function isRevert(pr: RawPullRequestEvent): boolean {
  return REVERT_REGEX.test(pr.title);
}

function createAggregate(login: string): MutableEngineerAggregate {
  return {
    login,
    authoredPRs: [],
    reviewsAuthored: [],
    deliveryRaw: 0,
    leverageRaw: 0,
    qualityRaw: 0,
    bugfixCount: 0,
    revertCount: 0,
    reviewCommentsAuthored: 0,
    distinctAuthorsReviewed: 0,
    weeklyRawImpact: [],
    reviewedAuthors: new Set<string>(),
    reviewBasePoints: 0,
    prContributions: [],
    reviewContributions: [],
    weeklyMap: new Map(),
  };
}

function getOrCreateAggregate(
  aggregateByLogin: Map<string, MutableEngineerAggregate>,
  login: string,
): MutableEngineerAggregate {
  const existing = aggregateByLogin.get(login);
  if (existing) {
    return existing;
  }
  const created = createAggregate(login);
  aggregateByLogin.set(login, created);
  return created;
}

export function normalizeWithFallback(raw: number, maxRaw: number): number {
  const safeRaw = Math.max(0, raw);
  if (maxRaw > 0) {
    return clamp(Math.log1p(safeRaw) / Math.log1p(maxRaw), 0, 1);
  }
  return 0;
}

function calculateBalanceFactor(delivery: number, leverage: number, quality: number): number {
  const total = delivery + leverage + quality + EPSILON;
  const shares = [delivery / total, leverage / total, quality / total];
  let entropy = 0;
  for (const share of shares) {
    entropy += share > 0 ? -share * Math.log(share + EPSILON) : 0;
  }
  const normalizedEntropy = entropy / Math.log(3);
  return BALANCE_FLOOR + BALANCE_SPREAD * normalizedEntropy;
}

function calculateConfidence(aggregate: EngineerAggregate): EngineerImpact["confidence"] {
  const score =
    100 *
    (0.45 * Math.min(aggregate.authoredPRs.length / 6, 1) +
      0.35 * Math.min(aggregate.reviewsAuthored.length / 18, 1) +
      0.2 * Math.min(aggregate.reviewCommentsAuthored / 25, 1));
  return {
    score: Number(score.toFixed(1)),
    authoredPRs: aggregate.authoredPRs.length,
    reviewsAuthored: aggregate.reviewsAuthored.length,
    reviewCommentsAuthored: aggregate.reviewCommentsAuthored,
  };
}

function toOneDecimal(value: number): number {
  const rounded = Number(value.toFixed(1));
  if (value < 100 && rounded === 100) {
    return 99.9;
  }
  return rounded;
}

function createWhySummary(
  aggregate: EngineerAggregate,
  deliveryScore: number,
  leverageScore: number,
  qualityScore: number,
): string {
  const pillars = [
    { key: "delivery", score: deliveryScore },
    { key: "leverage", score: leverageScore },
    { key: "quality", score: qualityScore },
  ] as const;
  const sortedPillars = [...pillars].sort((a, b) => b.score - a.score);

  const topPillar = sortedPillars[0]?.key ?? "delivery";
  const authoredCount = aggregate.authoredPRs.length;
  const reviewCount = aggregate.reviewsAuthored.length;
  const breadth = aggregate.distinctAuthorsReviewed;
  const bugfixCount = aggregate.bugfixCount;
  const revertCount = aggregate.revertCount;

  if (topPillar === "delivery") {
    return `Delivery-led impact: ${authoredCount} merged PRs, with leverage support from ${reviewCount} reviews across ${breadth} collaborators.`;
  }
  if (topPillar === "leverage") {
    return `Leverage-led impact: ${reviewCount} reviews across ${breadth} collaborators, backed by ${authoredCount} merged PRs.`;
  }
  return `Quality-led impact: ${bugfixCount} bugfix PRs with ${revertCount} revert PRs, plus ${authoredCount} merged PRs.`;
}

function createDrivers(
  aggregate: EngineerAggregate,
  deliveryScore: number,
  leverageScore: number,
  qualityScore: number,
): EngineerImpact["drivers"] {
  return [
    {
      id: "delivery",
      label: "Delivery",
      value: toOneDecimal(deliveryScore),
      definition: "Merged PR impact from scope, diff size, and linked issue closures.",
    },
    {
      id: "leverage",
      label: "Leverage",
      value: toOneDecimal(leverageScore),
      definition:
        "Review help on others' PRs weighted by review state, substance proxy, and teammate breadth.",
    },
    {
      id: "quality",
      label: "Quality",
      value: toOneDecimal(qualityScore),
      definition:
        "Bugfix signal bonus minus revert penalty (does not include subjective review-outcome penalties).",
    },
    {
      id: "bugfix_prs",
      label: "Bugfix PRs",
      value: aggregate.bugfixCount,
      definition: "Count of merged PRs matching bug/fix/regression/hotfix signals.",
    },
    {
      id: "reverts",
      label: "Revert PRs",
      value: aggregate.revertCount,
      definition: "Count of authored merged PRs with revert indicators.",
    },
    {
      id: "review_breadth",
      label: "Review Breadth",
      value: aggregate.distinctAuthorsReviewed,
      definition: "Number of distinct PR authors reviewed, excluding self-reviews.",
    },
  ];
}

function buildWeeks(windowStart: string, windowEnd: string): string[] {
  const start = new Date(windowStart);
  const end = new Date(windowEnd);
  const firstWeek = new Date(start);
  firstWeek.setUTCDate(firstWeek.getUTCDate() - 7 * 13);
  const weeks: string[] = [];
  const cursor = new Date(firstWeek);
  while (cursor <= end) {
    weeks.push(toWeekStartIso(cursor.toISOString()));
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return weeks.filter((week, index, array) => array.indexOf(week) === index).slice(-13);
}

function finalizeAggregates(input: ImpactComputeInput): MutableEngineerAggregate[] {
  const aggregateByLogin = new Map<string, MutableEngineerAggregate>();

  for (const pr of input.pullRequests) {
    const authorAggregate = getOrCreateAggregate(aggregateByLogin, pr.authorLogin);
    const deliveryPoints = scoreDelivery(pr);
    const weekStart = toWeekStartIso(pr.mergedAt);

    authorAggregate.authoredPRs.push(pr);
    authorAggregate.deliveryRaw += deliveryPoints;
    authorAggregate.prContributions.push({
      number: pr.number,
      title: pr.title,
      url: pr.url,
      mergedAt: pr.mergedAt,
      contribution: deliveryPoints,
    });

    const weekBucket = getOrCreateWeekBucket(authorAggregate, weekStart);
    weekBucket.deliveryRaw += deliveryPoints;

    if (isBugfix(pr)) {
      authorAggregate.bugfixCount += 1;
      weekBucket.qualityRaw += 1;
    }
    if (isRevert(pr)) {
      authorAggregate.revertCount += 1;
      weekBucket.qualityRaw -= 1.2;
    }

    for (const review of pr.reviews) {
      if (review.reviewerLogin === pr.authorLogin) {
        continue;
      }

      const reviewAggregate = getOrCreateAggregate(aggregateByLogin, review.reviewerLogin);
      const reviewPoints = scoreReview(review);
      const reviewWeekStart = review.submittedAt
        ? toWeekStartIso(review.submittedAt)
        : weekStart;

      reviewAggregate.reviewsAuthored.push(review);
      reviewAggregate.reviewBasePoints += reviewPoints;
      reviewAggregate.reviewCommentsAuthored += review.commentCount;
      reviewAggregate.reviewedAuthors.add(pr.authorLogin);
      reviewAggregate.reviewContributions.push({
        prNumber: pr.number,
        url: review.url,
        state: review.state,
        submittedAt: review.submittedAt,
        contribution: reviewPoints,
      });

      const reviewWeekBucket = getOrCreateWeekBucket(reviewAggregate, reviewWeekStart);
      reviewWeekBucket.leverageRaw += reviewPoints;
    }
  }

  for (const aggregate of aggregateByLogin.values()) {
    aggregate.distinctAuthorsReviewed = aggregate.reviewedAuthors.size;
    const breadthBoost =
      0.85 +
      0.15 *
        (Math.min(Math.log1p(aggregate.distinctAuthorsReviewed), Math.log1p(12)) /
          Math.log1p(12));
    aggregate.leverageRaw = aggregate.reviewBasePoints * breadthBoost;
    aggregate.qualityRaw = Math.max(0, aggregate.bugfixCount - 1.2 * aggregate.revertCount);
    aggregate.weeklyRawImpact = [...aggregate.weeklyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStart, values]) => ({
        weekStart,
        deliveryRaw: values.deliveryRaw,
        leverageRaw: values.leverageRaw,
        qualityRaw: Math.max(0, values.qualityRaw),
      }));
  }

  return [...aggregateByLogin.values()];
}

export function computeImpact(input: ImpactComputeInput): ImpactComputeResult {
  const aggregates = finalizeAggregates(input);
  const deliveryValues = aggregates.map((entry) => entry.deliveryRaw);
  const leverageValues = aggregates.map((entry) => entry.leverageRaw);
  const qualityValues = aggregates.map((entry) => entry.qualityRaw);

  const deliveryMax = Math.max(0, ...deliveryValues);
  const leverageMax = Math.max(0, ...leverageValues);
  const qualityMax = Math.max(0, ...qualityValues);
  const weeks = buildWeeks(input.windowStart, input.windowEnd);

  const engineers: EngineerImpact[] = aggregates.map((aggregate) => {
    const deliveryScore = 100 * normalizeWithFallback(aggregate.deliveryRaw, deliveryMax);
    const leverageScore = 100 * normalizeWithFallback(aggregate.leverageRaw, leverageMax);
    const qualityScore = 100 * normalizeWithFallback(aggregate.qualityRaw, qualityMax);
    const balanceFactor = calculateBalanceFactor(
      deliveryScore,
      leverageScore,
      qualityScore,
    );
    const baseScore =
      DELIVERY_WEIGHT * deliveryScore +
      LEVERAGE_WEIGHT * leverageScore +
      QUALITY_WEIGHT * qualityScore;
    const impactScore = baseScore * balanceFactor;
    const confidence = calculateConfidence(aggregate);

    const weeklyMap = new Map(
      aggregate.weeklyRawImpact.map((week) => [week.weekStart, week]),
    );
    const weeklyTrend = weeks.map((weekStart) => {
      const raw = weeklyMap.get(weekStart) ?? {
        deliveryRaw: 0,
        leverageRaw: 0,
        qualityRaw: 0,
      };
      const weekDelivery = 100 * normalizeWithFallback(raw.deliveryRaw, deliveryMax);
      const weekLeverage = 100 * normalizeWithFallback(raw.leverageRaw, leverageMax);
      const weekQuality = 100 * normalizeWithFallback(raw.qualityRaw, qualityMax);
      const weekBase =
        DELIVERY_WEIGHT * weekDelivery +
        LEVERAGE_WEIGHT * weekLeverage +
        QUALITY_WEIGHT * weekQuality;
      return {
        weekStart,
        impact: toOneDecimal(weekBase * balanceFactor),
      };
    });

    return {
      login: aggregate.login,
      rank: 0,
      impactScore: toOneDecimal(impactScore),
      pillars: {
        delivery: toOneDecimal(deliveryScore),
        leverage: toOneDecimal(leverageScore),
        quality: toOneDecimal(qualityScore),
      },
      raw: {
        delivery: toOneDecimal(aggregate.deliveryRaw),
        leverage: toOneDecimal(aggregate.leverageRaw),
        quality: toOneDecimal(aggregate.qualityRaw),
      },
      confidence,
      why: createWhySummary(aggregate, deliveryScore, leverageScore, qualityScore),
      drivers: createDrivers(aggregate, deliveryScore, leverageScore, qualityScore),
      topPullRequests: [...aggregate.prContributions]
        .sort((a, b) => b.contribution - a.contribution)
        .slice(0, 3)
        .map((entry) => ({
          ...entry,
          contribution: toOneDecimal(entry.contribution),
        })),
      topReviews: [...aggregate.reviewContributions]
        .sort((a, b) => b.contribution - a.contribution)
        .slice(0, 3)
        .map((entry) => ({
          ...entry,
          contribution: toOneDecimal(entry.contribution),
        })),
      weeklyTrend,
    };
  });

  engineers.sort((a, b) => b.impactScore - a.impactScore || a.login.localeCompare(b.login));
  engineers.forEach((engineer, index) => {
    engineer.rank = index + 1;
  });

  const leaderboard = engineers.slice(0, 5).map((engineer) => ({
    login: engineer.login,
    rank: engineer.rank,
    impactScore: engineer.impactScore,
    pillars: engineer.pillars,
    why: engineer.why,
    confidence: engineer.confidence.score,
  }));

  const reviewCount = input.pullRequests.reduce((count, pr) => count + pr.reviews.length, 0);
  return {
    leaderboard,
    engineers,
    counts: {
      prCount: input.pullRequests.length,
      reviewCount,
      engineerCount: engineers.length,
    },
  };
}
