import type { ProviderResult } from "../types";

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const UPSTREAM_TIMEOUT_MS = 8000;

async function fetchTmdb(
	path: string,
	params: Record<string, string>,
	token: string,
): Promise<ProviderResult> {
	if (!token) {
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

	try {
		const response = await fetch(url.toString(), {
			method: "GET",
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/json",
			},
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
		});

		if (!response.ok) {
			return {
				ok: false,
				status: 502,
				code: "UPSTREAM_ERROR",
				message: "TMDB service returned an error.",
			};
		}

		const data: unknown = await response.json();
		return { ok: true, data };
	} catch {
		return {
			ok: false,
			status: 502,
			code: "UPSTREAM_UNAVAILABLE",
			message: "Unable to reach TMDB service.",
		};
	}
}

export function getTrendingMovies(page: number, token: string): Promise<ProviderResult> {
	return fetchTmdb("/trending/movie/day", { page: String(page) }, token);
}

export function getTrendingTv(page: number, token: string): Promise<ProviderResult> {
	return fetchTmdb("/trending/tv/day", { page: String(page) }, token);
}

export function searchMovies(query: string, page: number, token: string): Promise<ProviderResult> {
	return fetchTmdb(
		"/search/movie",
		{ query, page: String(page), include_adult: "false" },
		token,
	);
}

export function searchTv(query: string, page: number, token: string): Promise<ProviderResult> {
	return fetchTmdb(
		"/search/tv",
		{ query, page: String(page), include_adult: "false" },
		token,
	);
}

export function getMovieDetails(id: number, token: string): Promise<ProviderResult> {
	return fetchTmdb(`/movie/${id}`, {}, token);
}

export function getTvDetails(id: number, token: string): Promise<ProviderResult> {
	return fetchTmdb(`/tv/${id}`, {}, token);
}
