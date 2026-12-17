import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

function testEnv(overrides: Partial<Env> = {}): Env {
	return {
		...(env as Env),
		TMDB_ACCESS_TOKEN: "test-tmdb-token",
		RAWG_API_KEY: "test-rawg-key",
		ENVIRONMENT: "production",
		ALLOWED_ORIGINS: "http://localhost:8081",
		...overrides,
	};
}

async function callWorker(
	url: string,
	init?: RequestInit<IncomingRequestCfProperties>,
	envOverrides?: Partial<Env>,
): Promise<Response> {
	const request = new IncomingRequest(url, init);
	const ctx = createExecutionContext();
	const response = await worker.fetch(request, testEnv(envOverrides), ctx);
	await waitOnExecutionContext(ctx);
	return response;
}

describe("Stage 6: API response caching", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns X-Cache: MISS on first request and X-Cache: HIT on repeated request", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(
				async () => new Response(JSON.stringify({ id: 550, title: "Fight Club" }), { status: 200 }),
			);

		const url = "https://cache-test-1.example.com/api/movies/550";
		const first = await callWorker(url);
		expect(first.status).toBe(200);
		expect(first.headers.get("X-Cache")).toBe("MISS");
		expect(first.headers.get("Cache-Control")).toBe(
			"public, max-age=43200, s-maxage=43200, stale-if-error=3600",
		);
		expect(await first.json()).toEqual({ id: 550, title: "Fight Club" });

		const second = await callWorker(url);
		expect(second.status).toBe(200);
		expect(second.headers.get("X-Cache")).toBe("HIT");
		expect(await second.json()).toEqual({ id: 550, title: "Fight Club" });
		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});

	it("uses separate cache entries for different search queries and pages", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const reqUrl = typeof input === "string" ? input : input.toString();
			return new Response(JSON.stringify({ upstream: reqUrl }), { status: 200 });
		});

		const resA = await callWorker("https://cache-test-2.example.com/api/movies/search?q=dune&page=1");
		const resB = await callWorker("https://cache-test-2.example.com/api/movies/search?q=dune&page=2");
		const resC = await callWorker(
			"https://cache-test-2.example.com/api/movies/search?q=arrival&page=1",
		);

		expect(resA.headers.get("X-Cache")).toBe("MISS");
		expect(resA.headers.get("Cache-Control")).toBe(
			"public, max-age=300, s-maxage=300, stale-if-error=3600",
		);
		expect(resB.headers.get("X-Cache")).toBe("MISS");
		expect(resC.headers.get("X-Cache")).toBe("MISS");
		expect(fetchSpy).toHaveBeenCalledTimes(3);

		const resARepeat = await callWorker(
			"https://cache-test-2.example.com/api/movies/search?page=1&q=%20dune%20",
		);
		expect(resARepeat.headers.get("X-Cache")).toBe("HIT");
		expect(fetchSpy).toHaveBeenCalledTimes(3);
	});

	it("does not cache upstream error responses", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(new Response("Upstream error", { status: 500 }))
			.mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), { status: 200 }));

		const url = "https://cache-test-3.example.com/api/tv/trending";
		const first = await callWorker(url);
		expect(first.status).toBe(502);
		expect(first.headers.get("X-Cache")).toBeNull();

		const second = await callWorker(url);
		expect(second.status).toBe(200);
		expect(second.headers.get("X-Cache")).toBe("MISS");
		expect(second.headers.get("Cache-Control")).toBe(
			"public, max-age=1800, s-maxage=1800, stale-if-error=3600",
		);
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it("applies request-specific CORS headers on cache hits", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(
			async () => new Response(JSON.stringify({ results: [] }), { status: 200 }),
		);

		const url = "https://cache-test-4.example.com/api/games/trending";

		// Native request (no Origin) populates the cache.
		const nativeRes = await callWorker(url);
		expect(nativeRes.headers.get("X-Cache")).toBe("MISS");
		expect(nativeRes.headers.get("Access-Control-Allow-Origin")).toBeNull();

		// Allowed browser origin hits the cache and still receives its CORS header.
		const allowedBrowserRes = await callWorker(url, {
			headers: { Origin: "http://localhost:8081" },
		});
		expect(allowedBrowserRes.headers.get("X-Cache")).toBe("HIT");
		expect(allowedBrowserRes.headers.get("Access-Control-Allow-Origin")).toBe(
			"http://localhost:8081",
		);

		// Disallowed browser origin hits the cache without receiving Access-Control-Allow-Origin.
		const disallowedBrowserRes = await callWorker(url, {
			headers: { Origin: "https://evil.example.com" },
		});
		expect(disallowedBrowserRes.headers.get("X-Cache")).toBe("HIT");
		expect(disallowedBrowserRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
	});
});
