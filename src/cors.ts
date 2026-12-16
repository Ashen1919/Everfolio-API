import type { Env } from "./types";

const ALLOWED_METHODS = "GET, OPTIONS";
const ALLOWED_HEADERS = "Content-Type";
const PREFLIGHT_MAX_AGE = "86400";

/**
 * Parses a comma-separated ALLOWED_ORIGINS env string into a Set of exact origins.
 * Wildcards ("*") are intentionally ignored to prevent accidental open CORS.
 */
export function parseAllowedOrigins(rawOrigins?: string): Set<string> {
	const origins = new Set<string>();
	if (!rawOrigins) {
		return origins;
	}

	for (const entry of rawOrigins.split(",")) {
		const trimmed = entry.trim();
		if (trimmed && trimmed !== "*") {
			origins.add(trimmed);
		}
	}

	return origins;
}

/**
 * Builds CORS headers for a request based on its Origin header and configured allowlist.
 * Requests without an Origin header (e.g. React Native iOS/Android) receive no
 * Access-Control-Allow-Origin header and are not blocked.
 */
export function buildCorsHeaders(request: Request, env: Env): Headers {
	const headers = new Headers();
	headers.set("Vary", "Origin");

	const origin = request.headers.get("Origin");
	if (!origin) {
		return headers;
	}

	const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
	if (allowedOrigins.has(origin)) {
		headers.set("Access-Control-Allow-Origin", origin);
		headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
		headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
	}

	return headers;
}

/**
 * Handles OPTIONS CORS preflight requests.
 */
export function handlePreflight(request: Request, env: Env): Response {
	const origin = request.headers.get("Origin");
	const headers = buildCorsHeaders(request, env);

	if (origin && !headers.has("Access-Control-Allow-Origin")) {
		return new Response(null, {
			status: 403,
			headers,
		});
	}

	if (headers.has("Access-Control-Allow-Origin")) {
		headers.set("Access-Control-Max-Age", PREFLIGHT_MAX_AGE);
	}

	return new Response(null, {
		status: 204,
		headers,
	});
}
