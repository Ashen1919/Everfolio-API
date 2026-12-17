import {
	buildCacheKey,
	cacheAndReturnResponse,
	getCachedResponse,
	type CacheCategory,
} from "./cache";
import { buildCorsHeaders, handlePreflight } from "./cors";
import {
	getGameDetails,
	getTrendingGames,
	searchGames,
} from "./providers/rawg";
import {
	getMovieDetails,
	getTrendingMovies,
	getTrendingTv,
	getTvDetails,
	searchMovies,
	searchTv,
} from "./providers/tmdb";
import { checkRateLimit, type RateLimitCategory } from "./rateLimit";
import { createRequestId, errorResponse, jsonResponse, logEvent } from "./response";
import type { Env, ProviderResult } from "./types";
import {
	validateMediaId,
	validatePage,
	validateQueryParams,
	validateSearchQuery,
	validateUrlLength,
} from "./validation";

type MediaKind = "movies" | "tv" | "games";

const TRENDING_HANDLERS: Record<
	MediaKind,
	(page: number, env: Env, requestId: string) => Promise<ProviderResult>
> = {
	movies: (page, env, requestId) => getTrendingMovies(page, env.TMDB_ACCESS_TOKEN, requestId),
	tv: (page, env, requestId) => getTrendingTv(page, env.TMDB_ACCESS_TOKEN, requestId),
	games: (page, env, requestId) => getTrendingGames(page, env.RAWG_API_KEY, requestId),
};

const SEARCH_HANDLERS: Record<
	MediaKind,
	(query: string, page: number, env: Env, requestId: string) => Promise<ProviderResult>
> = {
	movies: (query, page, env, requestId) =>
		searchMovies(query, page, env.TMDB_ACCESS_TOKEN, requestId),
	tv: (query, page, env, requestId) => searchTv(query, page, env.TMDB_ACCESS_TOKEN, requestId),
	games: (query, page, env, requestId) => searchGames(query, page, env.RAWG_API_KEY, requestId),
};

const DETAILS_HANDLERS: Record<
	MediaKind,
	(id: number, env: Env, requestId: string) => Promise<ProviderResult>
> = {
	movies: (id, env, requestId) => getMovieDetails(id, env.TMDB_ACCESS_TOKEN, requestId),
	tv: (id, env, requestId) => getTvDetails(id, env.TMDB_ACCESS_TOKEN, requestId),
	games: (id, env, requestId) => getGameDetails(id, env.RAWG_API_KEY, requestId),
};

function respondFromProvider(
	result: ProviderResult,
	corsHeaders: Headers,
	requestId: string,
): Response {
	if (!result.ok) {
		return errorResponse(
			result.status,
			result.code,
			result.message,
			undefined,
			corsHeaders,
			requestId,
		);
	}
	return jsonResponse(result.data, 200, corsHeaders, requestId);
}

function rateLimitedResponse(
	retryAfterSeconds: number,
	corsHeaders: Headers,
	requestId: string,
): Response {
	const headers = new Headers(corsHeaders);
	headers.set("Retry-After", String(retryAfterSeconds));
	return errorResponse(
		429,
		"RATE_LIMIT_EXCEEDED",
		"Too many requests. Please try again later.",
		undefined,
		headers,
		requestId,
	);
}

async function enforceRateLimit(
	request: Request,
	category: RateLimitCategory,
	env: Env,
	corsHeaders: Headers,
	requestId: string,
): Promise<Response | null> {
	const check = await checkRateLimit(request, category, env, requestId);
	if (!check.allowed) {
		return rateLimitedResponse(check.retryAfterSeconds ?? 60, corsHeaders, requestId);
	}
	return null;
}

async function fetchWithCache(
	cacheKey: Request,
	category: CacheCategory,
	corsHeaders: Headers,
	ctx: ExecutionContext,
	requestId: string,
	fetcher: () => Promise<ProviderResult>,
): Promise<Response> {
	const cached = await getCachedResponse(cacheKey, corsHeaders, requestId);
	if (cached) {
		return cached;
	}

	const result = await fetcher();
	if (!result.ok) {
		return errorResponse(
			result.status,
			result.code,
			result.message,
			undefined,
			corsHeaders,
			requestId,
		);
	}

	return cacheAndReturnResponse(cacheKey, category, result.data, corsHeaders, ctx, requestId);
}

async function handleTrending(
	request: Request,
	kind: MediaKind,
	url: URL,
	env: Env,
	corsHeaders: Headers,
	ctx: ExecutionContext,
	requestId: string,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, ["page"]);
	if (!paramCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			paramCheck.error,
			paramCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const pageCheck = validatePage(url.searchParams.get("page"));
	if (!pageCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			pageCheck.error,
			pageCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const limited = await enforceRateLimit(request, "trending", env, corsHeaders, requestId);
	if (limited) return limited;

	const cacheKey = buildCacheKey(url.origin, url.pathname, { page: pageCheck.value });
	return fetchWithCache(cacheKey, "trending", corsHeaders, ctx, requestId, () =>
		TRENDING_HANDLERS[kind](pageCheck.value, env, requestId),
	);
}

async function handleSearch(
	request: Request,
	kind: MediaKind,
	url: URL,
	env: Env,
	corsHeaders: Headers,
	ctx: ExecutionContext,
	requestId: string,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, ["q", "page"]);
	if (!paramCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			paramCheck.error,
			paramCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const queryCheck = validateSearchQuery(url.searchParams.get("q"));
	if (!queryCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			queryCheck.error,
			queryCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const pageCheck = validatePage(url.searchParams.get("page"));
	if (!pageCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			pageCheck.error,
			pageCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const limited = await enforceRateLimit(request, "search", env, corsHeaders, requestId);
	if (limited) return limited;

	const cacheKey = buildCacheKey(url.origin, url.pathname, {
		q: queryCheck.value,
		page: pageCheck.value,
	});
	return fetchWithCache(cacheKey, "search", corsHeaders, ctx, requestId, () =>
		SEARCH_HANDLERS[kind](queryCheck.value, pageCheck.value, env, requestId),
	);
}

async function handleDetails(
	request: Request,
	kind: MediaKind,
	rawId: string,
	url: URL,
	env: Env,
	corsHeaders: Headers,
	ctx: ExecutionContext,
	requestId: string,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, []);
	if (!paramCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			paramCheck.error,
			paramCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const idCheck = validateMediaId(rawId);
	if (!idCheck.ok) {
		return errorResponse(
			400,
			"INVALID_INPUT",
			idCheck.error,
			idCheck.field,
			corsHeaders,
			requestId,
		);
	}

	const limited = await enforceRateLimit(request, "details", env, corsHeaders, requestId);
	if (limited) return limited;

	const cacheKey = buildCacheKey(url.origin, url.pathname, {});
	return fetchWithCache(cacheKey, "details", corsHeaders, ctx, requestId, () =>
		DETAILS_HANDLERS[kind](idCheck.value, env, requestId),
	);
}

async function routeRequest(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
	corsHeaders: Headers,
	requestId: string,
): Promise<Response> {
	if (request.method !== "GET") {
		const headers = new Headers(corsHeaders);
		headers.set("Allow", "GET, OPTIONS");
		return errorResponse(
			405,
			"METHOD_NOT_ALLOWED",
			"Method not allowed. Only GET and OPTIONS are supported.",
			undefined,
			headers,
			requestId,
		);
	}

	const urlCheck = validateUrlLength(request.url);
	if (!urlCheck.ok) {
		return errorResponse(400, "INVALID_URL", urlCheck.error, undefined, corsHeaders, requestId);
	}

	const url = urlCheck.value;
	const path = url.pathname;

	if (path === "/health") {
		const paramCheck = validateQueryParams(url.searchParams, []);
		if (!paramCheck.ok) {
			return errorResponse(
				400,
				"INVALID_INPUT",
				paramCheck.error,
				paramCheck.field,
				corsHeaders,
				requestId,
			);
		}

		return jsonResponse({ ok: true, service: "everfolio-api" }, 200, corsHeaders, requestId);
	}

	// Development-only connectivity test routes.
	if (env.ENVIRONMENT === "development") {
		if (path === "/api/test/tmdb") {
			return respondFromProvider(
				await getTrendingMovies(1, env.TMDB_ACCESS_TOKEN, requestId),
				corsHeaders,
				requestId,
			);
		}
		if (path === "/api/test/rawg") {
			return respondFromProvider(
				await getTrendingGames(1, env.RAWG_API_KEY, requestId),
				corsHeaders,
				requestId,
			);
		}
	}

	const segments = path.split("/").filter(Boolean);
	if (segments.length === 3 && segments[0] === "api") {
		const [, resource, action] = segments;

		if (resource === "movies" || resource === "tv" || resource === "games") {
			if (action === "trending") {
				return handleTrending(request, resource, url, env, corsHeaders, ctx, requestId);
			}
			if (action === "search") {
				return handleSearch(request, resource, url, env, corsHeaders, ctx, requestId);
			}
			return handleDetails(request, resource, action, url, env, corsHeaders, ctx, requestId);
		}
	}

	return errorResponse(404, "NOT_FOUND", "Endpoint not found.", undefined, corsHeaders, requestId);
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const requestId = createRequestId();

		if (request.method === "OPTIONS") {
			const response = handlePreflight(request, env);
			response.headers.set("X-Request-Id", requestId);
			return response;
		}

		const corsHeaders = buildCorsHeaders(request, env);

		try {
			return await routeRequest(request, env, ctx, corsHeaders, requestId);
		} catch (err) {
			logEvent("error", "unhandled_worker_error", {
				requestId,
				method: request.method,
				errorName: err instanceof Error ? err.name : "UnknownError",
			});
			return errorResponse(
				500,
				"INTERNAL_ERROR",
				"An unexpected error occurred.",
				undefined,
				corsHeaders,
				requestId,
			);
		}
	},
};
