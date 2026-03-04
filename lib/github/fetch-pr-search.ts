import { requestGithubGraphql } from "@/lib/github/client";
import { SEARCH_MERGED_PRS_QUERY } from "@/lib/github/queries";
import type {
  FetchDataResult,
  RawPullRequestEvent,
  RawReviewEvent,
  ReviewOverflowCursor,
  ReviewState,
} from "@/lib/impact/types";

const DEFAULT_OWNER = "PostHog";
const DEFAULT_REPO = "posthog";
const DEFAULT_WINDOW_DAYS = 90;
const RANGE_DAYS = 30;

interface SearchResponse {
  search: {
    pageInfo: {
      hasNextPage: boolean;
      endCursor: string | null;
    };
    nodes: Array<PullRequestNode | null>;
  };
  rateLimit?: {
    remaining: number | null;
    resetAt: string | null;
  };
}

interface PullRequestNode {
  id: string;
  number: number;
  url: string;
  title: string;
  mergedAt: string;
  author: {
    login: string;
  } | null;
  additions: number | null;
  deletions: number | null;
  changedFiles: number | null;
  labels?: {
    nodes?: Array<{ name: string | null } | null> | null;
  } | null;
  closingIssuesReferences?: {
    totalCount?: number | null;
  } | null;
  reviews?: {
    totalCount?: number | null;
    pageInfo?: {
      hasNextPage: boolean;
      endCursor: string | null;
    } | null;
    nodes?: Array<ReviewNode | null> | null;
  } | null;
}

interface ReviewNode {
  author: {
    login: string;
  } | null;
  state: ReviewState;
  submittedAt: string | null;
  url: string;
  comments?: {
    totalCount?: number | null;
  } | null;
}

interface DateRange {
  start: string;
  end: string;
}

export interface FetchPullRequestSearchOptions {
  owner?: string;
  repo?: string;
  windowDays?: number;
  now?: Date;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value;
}

function splitDateRanges(windowStart: Date, windowEnd: Date): DateRange[] {
  const ranges: DateRange[] = [];
  let cursor = new Date(windowStart);
  while (cursor <= windowEnd) {
    const rangeStart = new Date(cursor);
    const rangeEnd = addDays(rangeStart, RANGE_DAYS - 1);
    const boundedEnd = rangeEnd > windowEnd ? windowEnd : rangeEnd;
    ranges.push({ start: formatDate(rangeStart), end: formatDate(boundedEnd) });
    cursor = addDays(boundedEnd, 1);
  }
  return ranges;
}

function buildSearchQuery(owner: string, repo: string, range: DateRange): string {
  return `repo:${owner}/${repo} is:pr is:merged merged:${range.start}..${range.end}`;
}

function parseReviewNode(node: ReviewNode | null, pr: RawPullRequestEvent): RawReviewEvent | null {
  if (!node?.author?.login) {
    return null;
  }

  return {
    prId: pr.id,
    prNumber: pr.number,
    prUrl: pr.url,
    prAuthorLogin: pr.authorLogin,
    reviewerLogin: node.author.login,
    state: node.state,
    submittedAt: node.submittedAt ?? null,
    url: node.url,
    commentCount: node.comments?.totalCount ?? 0,
  };
}

function parsePullRequestNode(
  node: PullRequestNode,
  missingNumericFieldPRNumbers: Set<number>,
): {
  pr: RawPullRequestEvent;
  reviewOverflow: ReviewOverflowCursor | null;
} | null {
  if (!node.author?.login) {
    return null;
  }

  let missingNumeric = false;
  const additions = typeof node.additions === "number" ? node.additions : 0;
  const deletions = typeof node.deletions === "number" ? node.deletions : 0;
  const changedFiles = typeof node.changedFiles === "number" ? node.changedFiles : 0;
  if (
    typeof node.additions !== "number" ||
    typeof node.deletions !== "number" ||
    typeof node.changedFiles !== "number"
  ) {
    missingNumeric = true;
    missingNumericFieldPRNumbers.add(node.number);
  }

  const labels = (node.labels?.nodes ?? [])
    .map((label) => label?.name)
    .filter((label): label is string => Boolean(label));

  const pr: RawPullRequestEvent = {
    id: node.id,
    number: node.number,
    url: node.url,
    title: node.title,
    mergedAt: node.mergedAt,
    authorLogin: node.author.login,
    additions,
    deletions,
    changedFiles,
    labels,
    closingIssuesCount: node.closingIssuesReferences?.totalCount ?? 0,
    reviews: [],
    reviewsTruncated: false,
    hadMissingNumericFields: missingNumeric,
  };

  const reviewNodes = node.reviews?.nodes ?? [];
  for (const reviewNode of reviewNodes) {
    const review = parseReviewNode(reviewNode, pr);
    if (review) {
      pr.reviews.push(review);
    }
  }

  const hasNextPage = node.reviews?.pageInfo?.hasNextPage ?? false;
  const endCursor = node.reviews?.pageInfo?.endCursor ?? null;
  const totalCount = node.reviews?.totalCount ?? pr.reviews.length;
  const reviewOverflow =
    hasNextPage && endCursor
      ? {
          prId: pr.id,
          prNumber: pr.number,
          totalCount,
          nextCursor: endCursor,
          fetchedCount: pr.reviews.length,
        }
      : null;

  return { pr, reviewOverflow };
}

export function getWindowBounds(
  now = new Date(),
  windowDays = DEFAULT_WINDOW_DAYS,
): { windowStart: string; windowEnd: string; ranges: DateRange[] } {
  const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const windowStart = addDays(windowEnd, -(windowDays - 1));
  return {
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    ranges: splitDateRanges(windowStart, windowEnd),
  };
}

export async function fetchMergedPullRequestSearch(
  options: FetchPullRequestSearchOptions = {},
): Promise<FetchDataResult> {
  const owner = options.owner ?? DEFAULT_OWNER;
  const repo = options.repo ?? DEFAULT_REPO;
  const bounds = getWindowBounds(options.now, options.windowDays ?? DEFAULT_WINDOW_DAYS);

  const pullRequestById = new Map<string, RawPullRequestEvent>();
  const reviewOverflowByPrId = new Map<string, ReviewOverflowCursor>();
  const missingNumericFieldPRNumbers = new Set<number>();
  const warningSet = new Set<string>();
  let remaining: number | null = null;
  let resetAt: string | null = null;

  for (const range of bounds.ranges) {
    let after: string | null = null;

    do {
      const query = buildSearchQuery(owner, repo, range);
      const response: { data: SearchResponse } = await requestGithubGraphql<SearchResponse>(
        SEARCH_MERGED_PRS_QUERY,
        { query, after },
      );
      const responseData: SearchResponse = response.data;

      remaining = responseData.rateLimit?.remaining ?? remaining;
      resetAt = responseData.rateLimit?.resetAt ?? resetAt;

      for (const node of responseData.search.nodes) {
        if (!node) {
          continue;
        }

        const parsed = parsePullRequestNode(node, missingNumericFieldPRNumbers);
        if (!parsed) {
          continue;
        }

        if (!pullRequestById.has(parsed.pr.id)) {
          pullRequestById.set(parsed.pr.id, parsed.pr);
        }

        if (parsed.reviewOverflow) {
          reviewOverflowByPrId.set(parsed.pr.id, parsed.reviewOverflow);
        }
      }

      after = responseData.search.pageInfo.hasNextPage
        ? responseData.search.pageInfo.endCursor
        : null;
    } while (after);
  }

  if (missingNumericFieldPRNumbers.size > 0) {
    warningSet.add(
      `Some PR numeric fields were missing and defaulted to 0 for ${missingNumericFieldPRNumbers.size} PRs.`,
    );
  }

  return {
    pullRequests: [...pullRequestById.values()].sort((a, b) => b.mergedAt.localeCompare(a.mergedAt)),
    reviewOverflow: [...reviewOverflowByPrId.values()],
    warnings: {
      warnings: [...warningSet],
      truncatedPRNumbers: [],
      missingNumericFieldPRNumbers: [...missingNumericFieldPRNumbers].sort((a, b) => a - b),
    },
    rateLimit: {
      remaining,
      resetAt,
    },
  };
}
