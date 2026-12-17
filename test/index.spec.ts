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

describe("Stage 8: End-to-end security & functionality", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("handles valid TV search and game search via trusted provider URLs", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async () => new Response(JSON.stringify({ results: [] }), { status: 200 }));

		const tvRes = await callWorker("https://e2e-1.example.com/api/tv/search?q=Severance&page=1");
		expect(tvRes.status).toBe(200);
		expect(fetchSpy.mock.calls[0]?.[0]).toBe(
			"https://api.themoviedb.org/3/search/tv?query=Severance&page=1&include_adult=false",
		);

		const gameRes = await callWorker("https://e2e-1.example.com/api/games/search?q=Hades&page=2");
		expect(gameRes.status).toBe(200);
		expect(fetchSpy.mock.calls[1]?.[0]).toBe(
			"https://api.rawg.io/api/games?key=test-rawg-key&search=Hades&page=2&page_size=20",
		);
	});

	it("rejects search queries below minimum or above maximum length with 400", async () => {
		const tooShort = await callWorker("https://e2e-2.example.com/api/movies/search?q=a");
		expect(tooShort.status).toBe(400);

		const tooLong = await callWorker(
			`https://e2e-2.example.com/api/movies/search?q=${"x".repeat(101)}`,
		);
		expect(tooLong.status).toBe(400);
	});

	it("rejects invalid page numbers and excessively long URLs with 400", async () => {
		const badPage = await callWorker("https://e2e-3.example.com/api/movies/trending?page=0");
		expect(badPage.status).toBe(400);

		const overMaxPage = await callWorker("https://e2e-3.example.com/api/games/trending?page=501");
		expect(overMaxPage.status).toBe(400);

		const oversizedUrl = `https://e2e-3.example.com/api/movies/search?q=${"a".repeat(2050)}`;
		const longUrlRes = await callWorker(oversizedUrl);
		expect(longUrlRes.status).toBe(400);
	});

	it("blocks arbitrary external URL proxy attempts", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");

		const paramAttempt = await callWorker(
			"https://e2e-4.example.com/api/movies/search?q=dune&url=https://evil.example.com",
		);
		expect(paramAttempt.status).toBe(400);

		const pathAttempt = await callWorker("https://e2e-4.example.com/https://evil.example.com");
		expect(pathAttempt.status).toBe(404);

		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
