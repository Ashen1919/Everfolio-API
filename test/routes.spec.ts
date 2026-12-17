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

describe("Stage 3: Routes and HTTP methods", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns minimal /health without leaking secret state", async () => {
		const res = await callWorker("https://example.com/health");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body).toEqual({ ok: true, service: "everfolio-api" });
	});

	it("returns 404 for unknown routes", async () => {
		const res = await callWorker("https://example.com/api/unknown");
		expect(res.status).toBe(404);
	});

	it("returns 405 with Allow header for unsupported methods", async () => {
		for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
			const res = await callWorker("https://example.com/health", { method });
			expect(res.status).toBe(405);
			expect(res.headers.get("Allow")).toBe("GET, OPTIONS");
		}
	});

	it("blocks dev-only test routes in production", async () => {
		const tmdbRes = await callWorker("https://example.com/api/test/tmdb");
		const rawgRes = await callWorker("https://example.com/api/test/rawg");
		expect(tmdbRes.status).toBe(404);
		expect(rawgRes.status).toBe(404);
	});

	it("allows dev-only test routes when ENVIRONMENT=development", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ results: [] }), { status: 200 }),
		);
		const res = await callWorker("https://example.com/api/test/tmdb", undefined, {
			ENVIRONMENT: "development",
		});
		expect(res.status).toBe(200);
	});

	it("validates query and ID parameters on /api/* routes", async () => {
		const emptySearch = await callWorker("https://example.com/api/movies/search?q=");
		expect(emptySearch.status).toBe(400);

		const badId = await callWorker("https://example.com/api/games/abc");
		expect(badId.status).toBe(400);

		const extraParam = await callWorker("https://example.com/api/tv/trending?foo=bar");
		expect(extraParam.status).toBe(400);
	});

	it("forwards valid TMDB and RAWG requests to fixed trusted URLs", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(
				async () => new Response(JSON.stringify({ results: [{ id: 1 }] }), { status: 200 }),
			);

		const movieSearch = await callWorker("https://example.com/api/movies/search?q=Dune&page=2");
		expect(movieSearch.status).toBe(200);
		expect(fetchSpy.mock.calls[0]?.[0]).toBe(
			"https://api.themoviedb.org/3/search/movie?query=Dune&page=2&include_adult=false",
		);

		const gameDetails = await callWorker("https://example.com/api/games/3498");
		expect(gameDetails.status).toBe(200);
		expect(fetchSpy.mock.calls[1]?.[0]).toBe(
			"https://api.rawg.io/api/games/3498?key=test-rawg-key",
		);
	});
});
