import { describe, expect, it } from "vitest";
import { computeImpact, normalizeWithFallback } from "./scoring";
import type { ImpactComputeInput, RawPullRequestEvent, RawReviewEvent } from "./types";

function makeReview(
  overrides: Partial<RawReviewEvent> = {},
): RawReviewEvent {
  return {
    prId: "PR_NODE_1",
    prNumber: 1,
    prUrl: "https://github.com/PostHog/posthog/pull/1",
    prAuthorLogin: "alice",
    reviewerLogin: "bob",
    state: "APPROVED",
    submittedAt: "2026-02-10T12:00:00Z",
    url: "https://github.com/PostHog/posthog/pull/1#pullrequestreview-1",
    commentCount: 2,
    ...overrides,
  };
}

function makePullRequest(
  overrides: Partial<RawPullRequestEvent> = {},
): RawPullRequestEvent {
  const id = overrides.id ?? "PR_NODE_1";
  const number = overrides.number ?? 1;
  const authorLogin = overrides.authorLogin ?? "alice";
  const url = overrides.url ?? `https://github.com/PostHog/posthog/pull/${number}`;
  return {
    id,
    number,
    url,
    title: "Improve dashboard loading",
    mergedAt: "2026-02-10T10:00:00Z",
    authorLogin,
    additions: 300,
    deletions: 120,
    changedFiles: 8,
    labels: [],
    closingIssuesCount: 1,
    reviews: [],
    reviewsTruncated: false,
    hadMissingNumericFields: false,
    ...overrides,
  };
}

function makeInput(pullRequests: RawPullRequestEvent[]): ImpactComputeInput {
  return {
    pullRequests,
    windowStart: "2025-12-04T00:00:00Z",
    windowEnd: "2026-03-03T00:00:00Z",
  };
}

describe("normalizeWithFallback", () => {
  it("normalizes using maxRaw when maxRaw is positive", () => {
    const value = normalizeWithFallback(5, 20);
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(1);
  });

  it("returns zero at raw=0 and one at raw=maxRaw", () => {
    expect(normalizeWithFallback(0, 5)).toBe(0);
    const value = normalizeWithFallback(5, 5);
    expect(value).toBe(1);
  });

  it("returns zero when maxRaw is zero", () => {
    expect(normalizeWithFallback(3, 0)).toBe(0);
    expect(normalizeWithFallback(0, 0)).toBe(0);
  });

  it("does not collapse two high values to the same normalized score", () => {
    const high = normalizeWithFallback(900, 1000);
    const higher = normalizeWithFallback(1000, 1000);
    expect(high).toBeLessThan(higher);
    expect(high).toBeLessThan(1);
    expect(higher).toBe(1);
  });
});

describe("computeImpact", () => {
  it("keeps top scores distinct when high-end raw delivery values differ", () => {
    const prs: RawPullRequestEvent[] = [
      makePullRequest({ id: "A", number: 101, authorLogin: "alpha", changedFiles: 50, additions: 9000 }),
      makePullRequest({ id: "B", number: 102, authorLogin: "bravo", changedFiles: 46, additions: 8200 }),
      makePullRequest({ id: "C", number: 103, authorLogin: "charlie", changedFiles: 42, additions: 7400 }),
      makePullRequest({ id: "D", number: 104, authorLogin: "delta", changedFiles: 38, additions: 6800 }),
      makePullRequest({ id: "E", number: 105, authorLogin: "echo", changedFiles: 34, additions: 6100 }),
    ];

    const result = computeImpact(makeInput(prs));
    const top = result.leaderboard.slice(0, 5).map((row) => row.impactScore);

    expect(new Set(top).size).toBeGreaterThan(1);
    expect(Math.min(...top)).toBeLessThan(Math.max(...top));
  });

  it("handles sparse quality distributions without collapsing all scores", () => {
    const prA = makePullRequest({
      id: "PR_NODE_A",
      number: 10,
      authorLogin: "alice",
      title: "hotfix: patch regression in ingestion",
      labels: ["bugfix"],
      reviews: [makeReview({ reviewerLogin: "bob", prId: "PR_NODE_A", prNumber: 10 })],
    });
    const prB = makePullRequest({
      id: "PR_NODE_B",
      number: 11,
      authorLogin: "carol",
      title: "Refactor metrics naming",
      labels: ["maintenance"],
      reviews: [makeReview({ reviewerLogin: "dave", prId: "PR_NODE_B", prNumber: 11 })],
    });

    const result = computeImpact(makeInput([prA, prB]));
    const alice = result.engineers.find((engineer) => engineer.login === "alice");
    const carol = result.engineers.find((engineer) => engineer.login === "carol");

    expect(alice).toBeDefined();
    expect(carol).toBeDefined();
    expect(alice?.pillars.quality).toBeGreaterThanOrEqual(0);
    expect(alice?.pillars.quality).toBeGreaterThan(carol?.pillars.quality ?? 0);
  });

  it("excludes self-reviews from leverage scoring", () => {
    const selfReview = makeReview({
      reviewerLogin: "alice",
      prAuthorLogin: "alice",
      state: "APPROVED",
      commentCount: 3,
    });
    const externalReview = makeReview({
      reviewerLogin: "bob",
      prAuthorLogin: "alice",
      state: "APPROVED",
      commentCount: 3,
    });
    const pr = makePullRequest({
      authorLogin: "alice",
      reviews: [selfReview, externalReview],
    });

    const result = computeImpact(makeInput([pr]));
    const alice = result.engineers.find((engineer) => engineer.login === "alice");
    const bob = result.engineers.find((engineer) => engineer.login === "bob");

    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
    expect(alice?.raw.leverage).toBe(0);
    expect(bob?.raw.leverage).toBeGreaterThan(0);
  });
});
