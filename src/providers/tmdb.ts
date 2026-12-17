import { logEvent } from "../response";
import type { ProviderResult } from "../types";
import { fetchUpstreamJson } from "./http";

const TMDB_BASE_URL = "https://api.themoviedb.org/3";

async function fetchTmdb(
	path: string,
	params: Record<string, string>,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	if (!token) {
		logEvent("error", "provider_missing_credential", {
			requestId,
			provider: "tmdb",
		});
		return {
			ok: false,
			status: 500,
			code: "CONFIGURATION_ERROR",
			message: "Service configuration error.",
		};
	}

	const url = new URL(`${TMDB_BASE_URL}${path}`);
	for (const [key, value] of Object.entries(params)) {
		url.searchParams.set(key, value);
	}

	return fetchUpstreamJson({
		provider: "tmdb",
		label: "TMDB",
		url: url.toString(),
		path,
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: "application/json",
		},
		requestId,
	});
}

export function getTrendingMovies(
	page: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb("/trending/movie/day", { page: String(page) }, token, requestId);
}

export function getTrendingTv(
	page: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb("/trending/tv/day", { page: String(page) }, token, requestId);
}

export function searchMovies(
	query: string,
	page: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb(
		"/search/movie",
		{ query, page: String(page), include_adult: "false" },
		token,
		requestId,
	);
}

export function searchTv(
	query: string,
	page: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb(
		"/search/tv",
		{ query, page: String(page), include_adult: "false" },
		token,
		requestId,
	);
}

export function getMovieDetails(
	id: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb(`/movie/${id}`, {}, token, requestId);
}

export function getTvDetails(
	id: number,
	token: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchTmdb(`/tv/${id}`, {}, token, requestId);
}
