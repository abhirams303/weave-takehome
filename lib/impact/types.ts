export type CacheState = "fresh" | "stale" | "snapshot";

export type ReviewState =
  | "APPROVED"
  | "CHANGES_REQUESTED"
  | "COMMENTED"
  | "DISMISSED"
  | "PENDING"
  | null;

export interface RawReviewEvent {
  prId: string;
  prNumber: number;
  prUrl: string;
  prAuthorLogin: string;
  reviewerLogin: string;
  state: ReviewState;
  submittedAt: string | null;
  url: string;
  commentCount: number;
}

export interface RawPullRequestEvent {
  id: string;
  number: number;
  url: string;
  title: string;
  mergedAt: string;
  authorLogin: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: string[];
  closingIssuesCount: number;
  reviews: RawReviewEvent[];
  reviewsTruncated: boolean;
  hadMissingNumericFields: boolean;
}

export interface FetchDataWarnings {
  warnings: string[];
  truncatedPRNumbers: number[];
  missingNumericFieldPRNumbers: number[];
}

export interface ReviewOverflowCursor {
  prId: string;
  prNumber: number;
  totalCount: number;
  nextCursor: string | null;
  fetchedCount: number;
}

export interface FetchDataResult {
  pullRequests: RawPullRequestEvent[];
  reviewOverflow: ReviewOverflowCursor[];
  warnings: FetchDataWarnings;
  rateLimit: {
    remaining: number | null;
    resetAt: string | null;
  };
}

export interface EngineerAggregate {
  login: string;
  authoredPRs: RawPullRequestEvent[];
  reviewsAuthored: RawReviewEvent[];
  deliveryRaw: number;
  leverageRaw: number;
  qualityRaw: number;
  bugfixCount: number;
  revertCount: number;
  reviewCommentsAuthored: number;
  distinctAuthorsReviewed: number;
  weeklyRawImpact: Array<{
    weekStart: string;
    deliveryRaw: number;
    leverageRaw: number;
    qualityRaw: number;
  }>;
}

export interface PillarScores {
  delivery: number;
  leverage: number;
  quality: number;
}

export interface EngineerConfidence {
  score: number;
  authoredPRs: number;
  reviewsAuthored: number;
  reviewCommentsAuthored: number;
}

export interface TopPRContribution {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  contribution: number;
}

export interface TopReviewContribution {
  prNumber: number;
  url: string;
  state: ReviewState;
  submittedAt: string | null;
  contribution: number;
}

export interface WeeklyTrendPoint {
  weekStart: string;
  impact: number;
}

export interface EngineerImpact {
  login: string;
  rank: number;
  impactScore: number;
  pillars: PillarScores;
  raw: {
    delivery: number;
    leverage: number;
    quality: number;
  };
  confidence: EngineerConfidence;
  why: string;
  drivers: Array<{
    id: string;
    label: string;
    value: number | string;
    definition: string;
  }>;
  topPullRequests: TopPRContribution[];
  topReviews: TopReviewContribution[];
  weeklyTrend: WeeklyTrendPoint[];
}

export interface LeaderboardRow {
  login: string;
  rank: number;
  impactScore: number;
  pillars: PillarScores;
  why: string;
  confidence: number;
}

export interface ImpactMethodDefinition {
  windowDays: number;
  weights: {
    delivery: number;
    leverage: number;
    quality: number;
  };
  normalization: string;
  balanceFactor: string;
  qualitySignals: string;
  exclusions: string[];
  reviewCapPerPR: number;
}

export interface ImpactMeta {
  repo: string;
  generatedAt: string;
  lastRefreshedAt: string | null;
  windowStart: string;
  windowEnd: string;
  cacheState: CacheState;
  isStale: boolean;
  rateLimitResetAt: string | null;
  warnings: string[];
  truncation: {
    reviewCapPerPR: number;
    truncatedPRCount: number;
    truncatedPRNumbers: number[];
  };
  dataQuality: {
    missingNumericFieldPRCount: number;
    missingNumericFieldPRNumbers: number[];
  };
  counts: {
    prCount: number;
    reviewCount: number;
    engineerCount: number;
  };
}

export interface ImpactApiPayload {
  meta: ImpactMeta;
  leaderboard: LeaderboardRow[];
  engineers: EngineerImpact[];
  method: ImpactMethodDefinition;
}

export interface ImpactComputeInput {
  pullRequests: RawPullRequestEvent[];
  windowStart: string;
  windowEnd: string;
}

export interface ImpactComputeResult {
  leaderboard: LeaderboardRow[];
  engineers: EngineerImpact[];
  counts: {
    prCount: number;
    reviewCount: number;
    engineerCount: number;
  };
}
