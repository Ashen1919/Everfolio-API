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
import { errorResponse, jsonResponse } from "./response";
import type { Env, ProviderResult } from "./types";
import {
	validateMediaId,
	validatePage,
	validateQueryParams,
	validateSearchQuery,
	validateUrlLength,
} from "./validation";

type MediaKind = "movies" | "tv" | "games";

const TRENDING_HANDLERS: Record<MediaKind, (page: number, env: Env) => Promise<ProviderResult>> = {
	movies: (page, env) => getTrendingMovies(page, env.TMDB_ACCESS_TOKEN),
	tv: (page, env) => getTrendingTv(page, env.TMDB_ACCESS_TOKEN),
	games: (page, env) => getTrendingGames(page, env.RAWG_API_KEY),
};

const SEARCH_HANDLERS: Record<
	MediaKind,
	(query: string, page: number, env: Env) => Promise<ProviderResult>
> = {
	movies: (query, page, env) => searchMovies(query, page, env.TMDB_ACCESS_TOKEN),
	tv: (query, page, env) => searchTv(query, page, env.TMDB_ACCESS_TOKEN),
	games: (query, page, env) => searchGames(query, page, env.RAWG_API_KEY),
};

const DETAILS_HANDLERS: Record<MediaKind, (id: number, env: Env) => Promise<ProviderResult>> = {
	movies: (id, env) => getMovieDetails(id, env.TMDB_ACCESS_TOKEN),
	tv: (id, env) => getTvDetails(id, env.TMDB_ACCESS_TOKEN),
	games: (id, env) => getGameDetails(id, env.RAWG_API_KEY),
};

function respondFromProvider(result: ProviderResult, corsHeaders: Headers): Response {
	if (!result.ok) {
		return errorResponse(result.status, result.code, result.message, undefined, corsHeaders);
	}
	return jsonResponse(result.data, 200, corsHeaders);
}

function rateLimitedResponse(retryAfterSeconds: number, corsHeaders: Headers): Response {
	const headers = new Headers(corsHeaders);
	headers.set("Retry-After", String(retryAfterSeconds));
	return errorResponse(
		429,
		"RATE_LIMIT_EXCEEDED",
		"Too many requests. Please try again later.",
		undefined,
		headers,
	);
}

async function enforceRateLimit(
	request: Request,
	category: RateLimitCategory,
	env: Env,
	corsHeaders: Headers,
): Promise<Response | null> {
	const check = await checkRateLimit(request, category, env);
	if (!check.allowed) {
		return rateLimitedResponse(check.retryAfterSeconds ?? 60, corsHeaders);
	}
	return null;
}

async function handleTrending(
	request: Request,
	kind: MediaKind,
	url: URL,
	env: Env,
	corsHeaders: Headers,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, ["page"]);
	if (!paramCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", paramCheck.error, paramCheck.field, corsHeaders);
	}

	const pageCheck = validatePage(url.searchParams.get("page"));
	if (!pageCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", pageCheck.error, pageCheck.field, corsHeaders);
	}

	const limited = await enforceRateLimit(request, "trending", env, corsHeaders);
	if (limited) return limited;

	const result = await TRENDING_HANDLERS[kind](pageCheck.value, env);
	return respondFromProvider(result, corsHeaders);
}

async function handleSearch(
	request: Request,
	kind: MediaKind,
	url: URL,
	env: Env,
	corsHeaders: Headers,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, ["q", "page"]);
	if (!paramCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", paramCheck.error, paramCheck.field, corsHeaders);
	}

	const queryCheck = validateSearchQuery(url.searchParams.get("q"));
	if (!queryCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", queryCheck.error, queryCheck.field, corsHeaders);
	}

	const pageCheck = validatePage(url.searchParams.get("page"));
	if (!pageCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", pageCheck.error, pageCheck.field, corsHeaders);
	}

	const limited = await enforceRateLimit(request, "search", env, corsHeaders);
	if (limited) return limited;

	const result = await SEARCH_HANDLERS[kind](queryCheck.value, pageCheck.value, env);
	return respondFromProvider(result, corsHeaders);
}

async function handleDetails(
	request: Request,
	kind: MediaKind,
	rawId: string,
	url: URL,
	env: Env,
	corsHeaders: Headers,
): Promise<Response> {
	const paramCheck = validateQueryParams(url.searchParams, []);
	if (!paramCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", paramCheck.error, paramCheck.field, corsHeaders);
	}

	const idCheck = validateMediaId(rawId);
	if (!idCheck.ok) {
		return errorResponse(400, "INVALID_INPUT", idCheck.error, idCheck.field, corsHeaders);
	}

	const limited = await enforceRateLimit(request, "details", env, corsHeaders);
	if (limited) return limited;

	const result = await DETAILS_HANDLERS[kind](idCheck.value, env);
	return respondFromProvider(result, corsHeaders);
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		if (request.method === "OPTIONS") {
			return handlePreflight(request, env);
		}

		const corsHeaders = buildCorsHeaders(request, env);

		if (request.method !== "GET") {
			const headers = new Headers(corsHeaders);
			headers.set("Allow", "GET, OPTIONS");
			return errorResponse(
				405,
				"METHOD_NOT_ALLOWED",
				"Method not allowed. Only GET and OPTIONS are supported.",
				undefined,
				headers,
			);
		}

		const urlCheck = validateUrlLength(request.url);
		if (!urlCheck.ok) {
			return errorResponse(400, "INVALID_URL", urlCheck.error, undefined, corsHeaders);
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
				);
			}

			return jsonResponse({ ok: true, service: "everfolio-api" }, 200, corsHeaders);
		}

		// Development-only connectivity test routes.
		if (env.ENVIRONMENT === "development") {
			if (path === "/api/test/tmdb") {
				return respondFromProvider(await getTrendingMovies(1, env.TMDB_ACCESS_TOKEN), corsHeaders);
			}
			if (path === "/api/test/rawg") {
				return respondFromProvider(await getTrendingGames(1, env.RAWG_API_KEY), corsHeaders);
			}
		}

		const segments = path.split("/").filter(Boolean);
		if (segments.length === 3 && segments[0] === "api") {
			const [, resource, action] = segments;

			if (resource === "movies" || resource === "tv" || resource === "games") {
				if (action === "trending") {
					return handleTrending(request, resource, url, env, corsHeaders);
				}
				if (action === "search") {
					return handleSearch(request, resource, url, env, corsHeaders);
				}
				return handleDetails(request, resource, action, url, env, corsHeaders);
			}
		}

		return errorResponse(404, "NOT_FOUND", "Endpoint not found.", undefined, corsHeaders);
	},
};
