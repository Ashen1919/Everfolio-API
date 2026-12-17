import { logEvent } from "../response";
import type { ProviderName, ProviderResult } from "../types";

const UPSTREAM_TIMEOUT_MS = 8000;

interface UpstreamFetchOptions {
	provider: ProviderName;
	label: string;
	url: string;
	path: string;
	headers: HeadersInit;
	requestId?: string;
}

function isTimeoutError(err: unknown): boolean {
	return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

/**
 * Performs a timeout-bounded GET request to a trusted upstream provider and
 * normalizes network, timeout, HTTP, and JSON-parse errors without leaking secrets.
 */
export async function fetchUpstreamJson(options: UpstreamFetchOptions): Promise<ProviderResult> {
	const { provider, label, url, path, headers, requestId } = options;

	try {
		const response = await fetch(url, {
			method: "GET",
			headers,
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
		});

		if (!response.ok) {
			logEvent("warn", "upstream_http_error", {
				requestId,
				provider,
				path,
				upstreamStatus: response.status,
			});
			return {
				ok: false,
				status: 502,
				code: "UPSTREAM_ERROR",
				message: `${label} service returned an error.`,
			};
		}

		let data: unknown;
		try {
			data = await response.json();
		} catch {
			logEvent("warn", "upstream_invalid_json", {
				requestId,
				provider,
				path,
			});
			return {
				ok: false,
				status: 502,
				code: "UPSTREAM_INVALID_RESPONSE",
				message: `${label} service returned an invalid response.`,
			};
		}

		if (data === null || typeof data !== "object") {
			logEvent("warn", "upstream_unexpected_payload", {
				requestId,
				provider,
				path,
			});
			return {
				ok: false,
				status: 502,
				code: "UPSTREAM_INVALID_RESPONSE",
				message: `${label} service returned an invalid response.`,
			};
		}

		return { ok: true, data };
	} catch (err) {
		const timedOut = isTimeoutError(err);
		logEvent("warn", timedOut ? "upstream_timeout" : "upstream_network_error", {
			requestId,
			provider,
			path,
		});
		return {
			ok: false,
			status: 502,
			code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
			message: timedOut
				? `${label} service timed out.`
				: `Unable to reach ${label} service.`,
		};
	}
}
