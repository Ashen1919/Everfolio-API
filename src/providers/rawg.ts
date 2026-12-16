import type { ProviderResult } from "../types";

const RAWG_BASE_URL = "https://api.rawg.io/api";
const UPSTREAM_TIMEOUT_MS = 8000;
const DEFAULT_PAGE_SIZE = "20";

async function fetchRawg(
	path: string,
	params: Record<string, string>,
	apiKey: string,
): Promise<ProviderResult> {
	if (!apiKey) {
		return {
			ok: false,
			status: 500,
			code: "CONFIGURATION_ERROR",
			message: "Service configuration error.",
		};
	}

	const url = new URL(`${RAWG_BASE_URL}${path}`);
	url.searchParams.set("key", apiKey);
	for (const [key, value] of Object.entries(params)) {
		url.searchParams.set(key, value);
	}

	try {
		const response = await fetch(url.toString(), {
			method: "GET",
			headers: {
				Accept: "application/json",
			},
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
		});

		if (!response.ok) {
			return {
				ok: false,
				status: 502,
				code: "UPSTREAM_ERROR",
				message: "RAWG service returned an error.",
			};
		}

		const data: unknown = await response.json();
		return { ok: true, data };
	} catch {
		return {
			ok: false,
			status: 502,
			code: "UPSTREAM_UNAVAILABLE",
			message: "Unable to reach RAWG service.",
		};
	}
}

export function getTrendingGames(page: number, apiKey: string): Promise<ProviderResult> {
	return fetchRawg(
		"/games",
		{
			ordering: "-added",
			page: String(page),
			page_size: DEFAULT_PAGE_SIZE,
		},
		apiKey,
	);
}

export function searchGames(query: string, page: number, apiKey: string): Promise<ProviderResult> {
	return fetchRawg(
		"/games",
		{
			search: query,
			page: String(page),
			page_size: DEFAULT_PAGE_SIZE,
		},
		apiKey,
	);
}

export function getGameDetails(id: number, apiKey: string): Promise<ProviderResult> {
	return fetchRawg(`/games/${id}`, {}, apiKey);
}
