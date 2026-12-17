import { logEvent } from "../response";
import type { ProviderResult } from "../types";
import { fetchUpstreamJson } from "./http";

const RAWG_BASE_URL = "https://api.rawg.io/api";
const DEFAULT_PAGE_SIZE = "20";

async function fetchRawg(
	path: string,
	params: Record<string, string>,
	apiKey: string,
	requestId?: string,
): Promise<ProviderResult> {
	if (!apiKey) {
		logEvent("error", "provider_missing_credential", {
			requestId,
			provider: "rawg",
		});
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

	return fetchUpstreamJson({
		provider: "rawg",
		label: "RAWG",
		url: url.toString(),
		path,
		headers: {
			Accept: "application/json",
		},
		requestId,
	});
}

export function getTrendingGames(
	page: number,
	apiKey: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchRawg(
		"/games",
		{
			ordering: "-added",
			page: String(page),
			page_size: DEFAULT_PAGE_SIZE,
		},
		apiKey,
		requestId,
	);
}

export function searchGames(
	query: string,
	page: number,
	apiKey: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchRawg(
		"/games",
		{
			search: query,
			page: String(page),
			page_size: DEFAULT_PAGE_SIZE,
		},
		apiKey,
		requestId,
	);
}

export function getGameDetails(
	id: number,
	apiKey: string,
	requestId?: string,
): Promise<ProviderResult> {
	return fetchRawg(`/games/${id}`, {}, apiKey, requestId);
}
