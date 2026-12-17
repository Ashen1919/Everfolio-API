import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

function testEnv(overrides: Partial<Env> = {}): Env {
	return {
		...(env as Env),
		TMDB_ACCESS_TOKEN: "test-tmdb-token",
		RAWG_API_KEY: "test-rawg-key",
		ENVIRONMENT: "production",
		ALLOWED_ORIGINS: "http://localhost:8081,http://localhost:19006",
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

describe("Stage 4: CORS policy", () => {
	it("sets Access-Control-Allow-Origin and Vary: Origin for allowed browser origin", async () => {
		const res = await callWorker("https://example.com/health", {
			headers: { Origin: "http://localhost:8081" },
		});
		expect(res.status).toBe(200);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:8081");
		expect(res.headers.get("Vary")).toBe("Origin");
	});

	it("omits Access-Control-Allow-Origin for disallowed browser origin", async () => {
		const res = await callWorker("https://example.com/health", {
			headers: { Origin: "https://evil.example.com" },
		});
		expect(res.status).toBe(200);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
		expect(res.headers.get("Vary")).toBe("Origin");
	});

	it("handles OPTIONS preflight for allowed and disallowed origins", async () => {
		const allowed = await callWorker("https://example.com/api/movies/trending", {
			method: "OPTIONS",
			headers: { Origin: "http://localhost:19006" },
		});
		expect(allowed.status).toBe(204);
		expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:19006");
		expect(allowed.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
		expect(allowed.headers.get("Vary")).toBe("Origin");

		const disallowed = await callWorker("https://example.com/api/movies/trending", {
			method: "OPTIONS",
			headers: { Origin: "https://evil.example.com" },
		});
		expect(disallowed.status).toBe(403);
		expect(disallowed.headers.get("Access-Control-Allow-Origin")).toBeNull();
		expect(disallowed.headers.get("Vary")).toBe("Origin");
	});

	it("supports native requests without an Origin header", async () => {
		const res = await callWorker("https://example.com/health");
		expect(res.status).toBe(200);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
		expect(res.headers.get("Vary")).toBe("Origin");
	});

	it("ignores wildcard '*' in ALLOWED_ORIGINS configuration", async () => {
		const res = await callWorker(
			"https://example.com/health",
			{ headers: { Origin: "https://any.example.com" } },
			{ ALLOWED_ORIGINS: "*" },
		);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
	});
});
