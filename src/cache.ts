export type CacheCategory = "trending" | "search" | "details";

export const CACHE_TTL_SECONDS: Record<CacheCategory, number> = {
	trending: 1800, // 30 minutes
	search: 300, // 5 minutes
	details: 43200, // 12 hours
};

const STALE_IF_ERROR_SECONDS = 3600; // 1 hour

/**
 * Builds a canonical GET cache key from the normalized URL path and query params.
 * Excludes client-specific headers (such as Origin) so CORS is applied dynamically per request.
 */
export function buildCacheKey(
	requestOrigin: string,
	pathname: string,
	normalizedParams: Record<string, string | number>,
): Request {
	const cacheUrl = new URL(`${requestOrigin}${pathname}`);
	const keys = Object.keys(normalizedParams).sort();
	for (const key of keys) {
		cacheUrl.searchParams.set(key, String(normalizedParams[key]));
	}
	return new Request(cacheUrl.toString(), { method: "GET" });
}

export function buildCacheControlHeader(category: CacheCategory): string {
	const ttl = CACHE_TTL_SECONDS[category];
	return `public, max-age=${ttl}, s-maxage=${ttl}, stale-if-error=${STALE_IF_ERROR_SECONDS}`;
}

/**
 * Looks up a cached response in Cloudflare's default Cache API and clones it
 * with the current request's CORS headers and X-Cache: HIT.
 */
export async function getCachedResponse(
	cacheKey: Request,
	corsHeaders: Headers,
	requestId?: string,
): Promise<Response | null> {
	const cache = caches.default;
	const cached = await cache.match(cacheKey);
	if (!cached) {
		return null;
	}

	const headers = new Headers(cached.headers);
	for (const [key, value] of corsHeaders.entries()) {
		headers.set(key, value);
	}
	headers.set("X-Cache", "HIT");
	if (requestId) {
		headers.set("X-Request-Id", requestId);
	}

	return new Response(cached.body, {
		status: cached.status,
		statusText: cached.statusText,
		headers,
	});
}

/**
 * Stores a successful (HTTP 200) response in caches.default without client-specific
 * CORS headers, and returns a client response with CORS headers and X-Cache: MISS.
 */
export function cacheAndReturnResponse(
	cacheKey: Request,
	category: CacheCategory,
	data: unknown,
	corsHeaders: Headers,
	ctx: ExecutionContext,
	requestId?: string,
): Response {
	const cacheControl = buildCacheControlHeader(category);
	const body = JSON.stringify(data);

	const cacheableResponse = new Response(body, {
		status: 200,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": cacheControl,
		},
	});

	ctx.waitUntil(caches.default.put(cacheKey, cacheableResponse.clone()));

	const clientHeaders = new Headers(corsHeaders);
	clientHeaders.set("Content-Type", "application/json; charset=utf-8");
	clientHeaders.set("Cache-Control", cacheControl);
	clientHeaders.set("X-Cache", "MISS");
	if (requestId) {
		clientHeaders.set("X-Request-Id", requestId);
	}

	return new Response(body, {
		status: 200,
		headers: clientHeaders,
	});
}
