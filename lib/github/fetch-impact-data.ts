import { requestGithubGraphql } from "@/lib/github/client";
import {
  getWindowBounds,
  type FetchPullRequestSearchOptions,
  fetchMergedPullRequestSearch,
} from "@/lib/github/fetch-pr-search";
import { PULL_REQUEST_REVIEWS_OVERFLOW_QUERY } from "@/lib/github/queries";
import type {
  FetchDataResult,
  RawReviewEvent,
  ReviewState,
  ReviewOverflowCursor,
} from "@/lib/impact/types";

export const REVIEW_CAP_PER_PR = 100;

interface ReviewOverflowResponse {
  node: {
    id: string;
    number: number;
    reviews: {
      totalCount: number | null;
      pageInfo: {
        hasNextPage: boolean;
        endCursor: string | null;
      };
      nodes: Array<{
        author: { login: string } | null;
        state: ReviewState;
        submittedAt: string | null;
        url: string;
        comments?: {
          totalCount?: number | null;
        } | null;
      } | null>;
    };
  } | null;
  rateLimit?: {
    remaining: number | null;
    resetAt: string | null;
  };
}

type ReviewOverflowNode = {
  author: { login: string } | null;
  state: ReviewState;
  submittedAt: string | null;
  url: string;
  comments?: {
    totalCount?: number | null;
  } | null;
} | null;

function parseOverflowReviewNode(
  node: ReviewOverflowNode,
  prContext: {
    prId: string;
    prNumber: number;
    prUrl: string;
    prAuthorLogin: string;
  },
): RawReviewEvent | null {
  if (!node?.author?.login) {
    return null;
  }

  return {
    prId: prContext.prId,
    prNumber: prContext.prNumber,
    prUrl: prContext.prUrl,
    prAuthorLogin: prContext.prAuthorLogin,
    reviewerLogin: node.author.login,
    state: node.state,
    submittedAt: node.submittedAt ?? null,
    url: node.url,
    commentCount: node.comments?.totalCount ?? 0,
  };
}

async function fetchOverflowReviewsForPr(
  overflow: ReviewOverflowCursor,
  prContext: {
    prId: string;
    prNumber: number;
    prUrl: string;
    prAuthorLogin: string;
  },
  existingCount: number,
): Promise<{
  additionalReviews: RawReviewEvent[];
  truncated: boolean;
  remaining: number | null;
  resetAt: string | null;
}> {
  let cursor = overflow.nextCursor;
  let fetchedCount = existingCount;
  let hasNextPage = true;
  let remaining: number | null = null;
  let resetAt: string | null = null;
  const additionalReviews: RawReviewEvent[] = [];

  while (cursor && hasNextPage && fetchedCount < REVIEW_CAP_PER_PR) {
    const { data } = await requestGithubGraphql<ReviewOverflowResponse>(
      PULL_REQUEST_REVIEWS_OVERFLOW_QUERY,
      { prId: overflow.prId, after: cursor },
    );

    remaining = data.rateLimit?.remaining ?? remaining;
    resetAt = data.rateLimit?.resetAt ?? resetAt;

    const reviewConnection = data.node?.reviews;
    if (!reviewConnection) {
      break;
    }

    for (const reviewNode of reviewConnection.nodes) {
      if (fetchedCount >= REVIEW_CAP_PER_PR) {
        break;
      }

      const parsed = parseOverflowReviewNode(reviewNode, prContext);
      if (!parsed) {
        continue;
      }

      additionalReviews.push(parsed);
      fetchedCount += 1;
    }

    hasNextPage = reviewConnection.pageInfo.hasNextPage;
    cursor = hasNextPage ? reviewConnection.pageInfo.endCursor : null;
  }

  const truncated = overflow.totalCount > REVIEW_CAP_PER_PR || (hasNextPage && fetchedCount >= REVIEW_CAP_PER_PR);
  return { additionalReviews, truncated, remaining, resetAt };
}

export type FetchImpactDataOptions = FetchPullRequestSearchOptions;

export async function fetchImpactData(
  options: FetchImpactDataOptions = {},
): Promise<
  FetchDataResult & {
    windowStart: string;
    windowEnd: string;
  }
> {
  const base = await fetchMergedPullRequestSearch(options);
  const bounds = getWindowBounds(options.now, options.windowDays);
  const truncatedPRNumbers = new Set<number>(base.warnings.truncatedPRNumbers);

  const pullRequestById = new Map(base.pullRequests.map((pr) => [pr.id, pr]));
  let remaining = base.rateLimit.remaining;
  let resetAt = base.rateLimit.resetAt;

  for (const overflow of base.reviewOverflow) {
    const pr = pullRequestById.get(overflow.prId);
    if (!pr) {
      continue;
    }

    const existingCount = pr.reviews.length;
    if (existingCount >= REVIEW_CAP_PER_PR) {
      pr.reviewsTruncated = true;
      truncatedPRNumbers.add(pr.number);
      continue;
    }

    const result = await fetchOverflowReviewsForPr(
      overflow,
      {
        prId: pr.id,
        prNumber: pr.number,
        prUrl: pr.url,
        prAuthorLogin: pr.authorLogin,
      },
      existingCount,
    );

    pr.reviews.push(...result.additionalReviews);
    if (pr.reviews.length > REVIEW_CAP_PER_PR) {
      pr.reviews.length = REVIEW_CAP_PER_PR;
    }
    if (result.truncated) {
      pr.reviewsTruncated = true;
      truncatedPRNumbers.add(pr.number);
    }

    remaining = result.remaining ?? remaining;
    resetAt = result.resetAt ?? resetAt;
  }

  const warnings = [...base.warnings.warnings];
  if (truncatedPRNumbers.size > 0) {
    warnings.push(
      `Review pagination capped at ${REVIEW_CAP_PER_PR} reviews for ${truncatedPRNumbers.size} PRs.`,
    );
  }

  return {
    pullRequests: [...pullRequestById.values()],
    reviewOverflow: [],
    warnings: {
      warnings,
      truncatedPRNumbers: [...truncatedPRNumbers].sort((a, b) => a - b),
      missingNumericFieldPRNumbers: [...base.warnings.missingNumericFieldPRNumbers].sort(
        (a, b) => a - b,
      ),
    },
    rateLimit: {
      remaining,
      resetAt,
    },
    windowStart: bounds.windowStart,
    windowEnd: bounds.windowEnd,
  };
}
