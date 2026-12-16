import type { ValidationResult } from "./types";

export const MAX_URL_LENGTH = 2048;
export const MIN_SEARCH_LENGTH = 2;
export const MAX_SEARCH_LENGTH = 100;
export const MAX_PAGE = 500;
export const MAX_MEDIA_ID = 2_147_483_647;

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const CONTROL_CHARS_PATTERN = /[\u0000-\u001F\u007F]/;

/**
 * Validates raw request URL length and parses it into a URL instance.
 */
export function validateUrlLength(rawUrl: string): ValidationResult<URL> {
	if (rawUrl.length > MAX_URL_LENGTH) {
		return {
			ok: false,
			error: `Request URL must not exceed ${MAX_URL_LENGTH} characters.`,
		};
	}

	try {
		return { ok: true, value: new URL(rawUrl) };
	} catch {
		return {
			ok: false,
			error: "Malformed request URL.",
		};
	}
}

/**
 * Ensures only expected query parameters are present and none are duplicated.
 */
export function validateQueryParams(
	searchParams: URLSearchParams,
	allowedKeys: readonly string[],
): ValidationResult<void> {
	const allowed = new Set(allowedKeys);
	const seen = new Set<string>();

	for (const [key] of searchParams.entries()) {
		if (!allowed.has(key)) {
			return {
				ok: false,
				error: `Unsupported query parameter: ${key}.`,
				field: key,
			};
		}

		if (seen.has(key)) {
			return {
				ok: false,
				error: `Duplicate query parameter: ${key}.`,
				field: key,
			};
		}

		seen.add(key);
	}

	return { ok: true, value: undefined };
}

/**
 * Validates and trims a required search query (2 to 100 characters, no control chars).
 */
export function validateSearchQuery(
	rawQuery: string | null,
): ValidationResult<string> {
	if (rawQuery === null) {
		return {
			ok: false,
			error: "Search query parameter 'q' is required.",
			field: "q",
		};
	}

	if (CONTROL_CHARS_PATTERN.test(rawQuery)) {
		return {
			ok: false,
			error: "Search query contains invalid control characters.",
			field: "q",
		};
	}

	const trimmed = rawQuery.trim();

	if (trimmed.length === 0) {
		return {
			ok: false,
			error: "Search query parameter 'q' must not be empty.",
			field: "q",
		};
	}

	if (trimmed.length < MIN_SEARCH_LENGTH) {
		return {
			ok: false,
			error: `Search query must be at least ${MIN_SEARCH_LENGTH} characters long.`,
			field: "q",
		};
	}

	if (trimmed.length > MAX_SEARCH_LENGTH) {
		return {
			ok: false,
			error: `Search query must not exceed ${MAX_SEARCH_LENGTH} characters.`,
			field: "q",
		};
	}

	return { ok: true, value: trimmed };
}

/**
 * Validates a positive integer media ID path segment.
 */
export function validateMediaId(rawId: string): ValidationResult<number> {
	if (!POSITIVE_INT_PATTERN.test(rawId)) {
		return {
			ok: false,
			error: "Media ID must be a positive integer.",
			field: "id",
		};
	}

	const parsed = Number(rawId);
	if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_MEDIA_ID) {
		return {
			ok: false,
			error: `Media ID must be an integer between 1 and ${MAX_MEDIA_ID}.`,
			field: "id",
		};
	}

	return { ok: true, value: parsed };
}

/**
 * Validates an optional page query parameter (defaults to 1, max 500).
 */
export function validatePage(rawPage: string | null): ValidationResult<number> {
	if (rawPage === null) {
		return { ok: true, value: 1 };
	}

	if (!POSITIVE_INT_PATTERN.test(rawPage)) {
		return {
			ok: false,
			error: "Page must be a positive integer.",
			field: "page",
		};
	}

	const parsed = Number(rawPage);
	if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_PAGE) {
		return {
			ok: false,
			error: `Page must be an integer between 1 and ${MAX_PAGE}.`,
			field: "page",
		};
	}

	return { ok: true, value: parsed };
}
