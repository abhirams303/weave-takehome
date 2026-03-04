export const REVIEW_NODE_FIELDS = `
fragment ReviewNodeFields on PullRequestReview {
  author { login }
  state
  submittedAt
  url
  comments(first: 1) {
    totalCount
  }
}
`;

export const PULL_REQUEST_NODE_FIELDS = `
${REVIEW_NODE_FIELDS}

fragment PullRequestNodeFields on PullRequest {
  id
  number
  url
  title
  mergedAt
  author { login }
  additions
  deletions
  changedFiles
  labels(first: 20) {
    nodes { name }
  }
  closingIssuesReferences(first: 10) {
    totalCount
  }
  reviews(first: 50) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      ...ReviewNodeFields
    }
  }
}
`;

export const SEARCH_MERGED_PRS_QUERY = `
${PULL_REQUEST_NODE_FIELDS}

query SearchMergedPRs($query: String!, $after: String) {
  search(query: $query, type: ISSUE, first: 50, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      ... on PullRequest {
        ...PullRequestNodeFields
      }
    }
  }
  rateLimit {
    cost
    remaining
    resetAt
  }
}
`;

export const PULL_REQUEST_REVIEWS_OVERFLOW_QUERY = `
${REVIEW_NODE_FIELDS}

query PullRequestReviewsOverflow($prId: ID!, $after: String) {
  node(id: $prId) {
    ... on PullRequest {
      id
      number
      reviews(first: 50, after: $after) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ReviewNodeFields
        }
      }
    }
  }
  rateLimit {
    cost
    remaining
    resetAt
  }
}
`;
