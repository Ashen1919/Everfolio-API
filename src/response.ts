import type { ApiErrorBody } from "./types";

export type LogLevel = "info" | "warn" | "error";

export function createRequestId(): string {
	return crypto.randomUUID();
}

/**
 * Emits a structured JSON log entry without sensitive headers, credentials, or query secrets.
 */
export function logEvent(
	level: LogLevel,
	event: string,
	meta: Record<string, string | number | boolean | undefined> = {},
): void {
	const entry = {
		timestamp: new Date().toISOString(),
		level,
		event,
		...meta,
	};

	const serialized = JSON.stringify(entry);
	if (level === "error") {
		console.error(serialized);
	} else if (level === "warn") {
		console.warn(serialized);
	} else {
		console.info(serialized);
	}
}

export function jsonResponse(
	data: unknown,
	status = 200,
	extraHeaders: HeadersInit = {},
	requestId?: string,
): Response {
	const headers = new Headers(extraHeaders);
	headers.set("Content-Type", "application/json; charset=utf-8");
	if (requestId) {
		headers.set("X-Request-Id", requestId);
	}

	return new Response(JSON.stringify(data), {
		status,
		headers,
	});
}

export function errorResponse(
	status: number,
	code: string,
	message: string,
	field?: string,
	extraHeaders: HeadersInit = {},
	requestId?: string,
): Response {
	const headers = new Headers(extraHeaders);
	if (requestId) {
		headers.set("X-Request-Id", requestId);
	}

	const body: ApiErrorBody = {
		ok: false,
		error: {
			code,
			message,
			...(field ? { field } : {}),
			...(requestId ? { requestId } : {}),
		},
	};

	return jsonResponse(body, status, headers, requestId);
}
