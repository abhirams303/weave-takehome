const GITHUB_GRAPHQL_ENDPOINT = "https://api.github.com/graphql";
const MAX_ATTEMPTS = 3;

export interface GraphqlRequestResult<T> {
  data: T;
  headers: Headers;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldRetry(status: number): boolean {
  return status >= 500 || status === 429;
}

export async function requestGithubGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<GraphqlRequestResult<T>> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error("GITHUB_TOKEN is required to query GitHub GraphQL.");
  }

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(GITHUB_GRAPHQL_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/vnd.github+json",
        },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
      });

      if (!response.ok) {
        const text = await response.text();
        if (shouldRetry(response.status) && attempt < MAX_ATTEMPTS) {
          await sleep(250 * 2 ** (attempt - 1));
          continue;
        }
        throw new Error(
          `GitHub GraphQL request failed: status=${response.status} body=${text}`,
        );
      }

      const payload = (await response.json()) as {
        data?: T;
        errors?: Array<{ message: string; type?: string }>;
      };

      if (payload.errors && payload.errors.length > 0) {
        const message = payload.errors.map((error) => error.message).join("; ");
        const maybeRetryable = payload.errors.some((error) =>
          error.message.toLowerCase().includes("rate limit"),
        );
        if (maybeRetryable && attempt < MAX_ATTEMPTS) {
          await sleep(250 * 2 ** (attempt - 1));
          continue;
        }
        throw new Error(`GitHub GraphQL returned errors: ${message}`);
      }

      if (!payload.data) {
        throw new Error("GitHub GraphQL returned empty data payload.");
      }

      return { data: payload.data, headers: response.headers };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < MAX_ATTEMPTS) {
        await sleep(250 * 2 ** (attempt - 1));
        continue;
      }
    }
  }

  throw lastError ?? new Error("Unknown GitHub GraphQL request failure.");
}
