import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

function makeMemoryLimiter(maxRequests: number): RateLimit {
	const counts = new Map<string, number>();
	return {
		async limit({ key }: RateLimitOptions): Promise<RateLimitOutcome> {
			const next = (counts.get(key) ?? 0) + 1;
			counts.set(key, next);
			return { success: next <= maxRequests };
		},
	};
}

function testEnv(overrides: Partial<Env> = {}): Env {
	return {
		...(env as Env),
		TMDB_ACCESS_TOKEN: "test-tmdb-token",
		RAWG_API_KEY: "test-rawg-key",
		ENVIRONMENT: "production",
		ALLOWED_ORIGINS: "http://localhost:8081",
		SEARCH_RATE_LIMITER: makeMemoryLimiter(20),
		CATALOG_RATE_LIMITER: makeMemoryLimiter(30),
		...overrides,
	};
}

async function callWorker(
	url: string,
	init?: RequestInit<IncomingRequestCfProperties>,
	customEnv?: Env,
): Promise<Response> {
	const request = new IncomingRequest(url, init);
	const ctx = createExecutionContext();
	const response = await worker.fetch(request, customEnv ?? testEnv(), ctx);
	await waitOnExecutionContext(ctx);
	return response;
}

describe("Stage 5: Rate limiting", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("allows requests within the search limit and blocks on limit+1 with 429 and Retry-After", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async () => new Response(JSON.stringify({ results: [] }), { status: 200 }));

		const sharedEnv = testEnv({
			SEARCH_RATE_LIMITER: makeMemoryLimiter(2),
		});

		const first = await callWorker(
			"https://example.com/api/movies/search?q=dune",
			{ headers: { "CF-Connecting-IP": "203.0.113.10" } },
			sharedEnv,
		);
		const second = await callWorker(
			"https://example.com/api/movies/search?q=arrival",
			{ headers: { "CF-Connecting-IP": "203.0.113.10" } },
			sharedEnv,
		);
		const third = await callWorker(
			"https://example.com/api/movies/search?q=interstellar",
			{ headers: { "CF-Connecting-IP": "203.0.113.10" } },
			sharedEnv,
		);

		expect(first.status).toBe(200);
		expect(second.status).toBe(200);
		expect(third.status).toBe(429);
		expect(third.headers.get("Retry-After")).toBe("60");
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it("separates trending and details rate-limit keys within CATALOG_RATE_LIMITER", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(
			async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
		);

		const sharedEnv = testEnv({
			CATALOG_RATE_LIMITER: makeMemoryLimiter(1),
		});

		const trending1 = await callWorker(
			"https://example.com/api/movies/trending",
			{ headers: { "CF-Connecting-IP": "203.0.113.11" } },
			sharedEnv,
		);
		const details1 = await callWorker(
			"https://example.com/api/movies/550",
			{ headers: { "CF-Connecting-IP": "203.0.113.11" } },
			sharedEnv,
		);
		const trending2 = await callWorker(
			"https://example.com/api/movies/trending",
			{ headers: { "CF-Connecting-IP": "203.0.113.11" } },
			sharedEnv,
		);

		expect(trending1.status).toBe(200);
		expect(details1.status).toBe(200);
		expect(trending2.status).toBe(429);
	});

	it("fails open safely if the rate limiter binding throws", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(
			async () => new Response(JSON.stringify({ results: [] }), { status: 200 }),
		);
		vi.spyOn(console, "warn").mockImplementation(() => {});

		const brokenEnv = testEnv({
			SEARCH_RATE_LIMITER: {
				async limit() {
					throw new Error("limiter unavailable");
				},
			},
		});

		const res = await callWorker(
			"https://example.com/api/tv/search?q=severance",
			undefined,
			brokenEnv,
		);
		expect(res.status).toBe(200);
	});
});
