import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

const SECRET_TMDB = "super-secret-tmdb-token-12345";
const SECRET_RAWG = "super-secret-rawg-key-67890";

function testEnv(overrides: Partial<Env> = {}): Env {
	return {
		...(env as Env),
		TMDB_ACCESS_TOKEN: SECRET_TMDB,
		RAWG_API_KEY: SECRET_RAWG,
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

describe("Stage 7: Error handling and safe logging", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns 502 with correlation ID when TMDB is unreachable without leaking secrets", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("connect ECONNREFUSED"));

		const res = await callWorker("https://errors-1.example.com/api/movies/trending");
		expect(res.status).toBe(502);

		const reqId = res.headers.get("X-Request-Id");
		expect(reqId).toBeTruthy();

		const text = await res.text();
		expect(text).not.toContain(SECRET_TMDB);
		expect(text).not.toContain("ECONNREFUSED");

		const body = JSON.parse(text);
		expect(body).toEqual({
			ok: false,
			error: {
				code: "UPSTREAM_UNAVAILABLE",
				message: "Unable to reach TMDB service.",
				requestId: reqId,
			},
		});

		const logs = warnSpy.mock.calls.flat().join(" ");
		expect(logs).not.toContain(SECRET_TMDB);
		expect(logs).toContain(reqId as string);
	});

	it("returns 502 when RAWG returns non-2xx without leaking API key", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("Invalid API key: " + SECRET_RAWG, { status: 401 }),
		);

		const res = await callWorker("https://errors-2.example.com/api/games/search?q=hades");
		expect(res.status).toBe(502);

		const text = await res.text();
		expect(text).not.toContain(SECRET_RAWG);
		expect(JSON.parse(text).error.code).toBe("UPSTREAM_ERROR");

		const logs = warnSpy.mock.calls.flat().join(" ");
		expect(logs).not.toContain(SECRET_RAWG);
	});

	it("returns 502 UPSTREAM_INVALID_RESPONSE on malformed upstream JSON", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>502</html>", { status: 200 }));

		const res = await callWorker("https://errors-3.example.com/api/tv/1399");
		expect(res.status).toBe(502);
		const body = await res.json<{ ok: false; error: { code: string } }>();
		expect(body.error.code).toBe("UPSTREAM_INVALID_RESPONSE");
	});

	it("returns 502 UPSTREAM_TIMEOUT when upstream request times out", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const timeoutErr = new Error("The operation timed out.");
		timeoutErr.name = "TimeoutError";
		vi.spyOn(globalThis, "fetch").mockRejectedValue(timeoutErr);

		const res = await callWorker("https://errors-4.example.com/api/movies/550");
		expect(res.status).toBe(502);
		const body = await res.json<{ ok: false; error: { code: string } }>();
		expect(body.error.code).toBe("UPSTREAM_TIMEOUT");
	});

	it("returns 500 without stack traces on unexpected internal errors", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(caches.default, "match").mockRejectedValue(new Error("cache storage exploded"));

		const res = await callWorker("https://errors-5.example.com/api/movies/trending");
		expect(res.status).toBe(500);

		const reqId = res.headers.get("X-Request-Id");
		expect(reqId).toBeTruthy();

		const text = await res.text();
		expect(text).not.toContain("cache storage exploded");
		expect(text).not.toContain("at ");

		const body = JSON.parse(text);
		expect(body).toEqual({
			ok: false,
			error: {
				code: "INTERNAL_ERROR",
				message: "An unexpected error occurred.",
				requestId: reqId,
			},
		});
		expect(errorSpy).toHaveBeenCalledTimes(1);
	});
});
