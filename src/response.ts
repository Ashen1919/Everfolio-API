import type { ApiErrorBody } from "./types";

export function jsonResponse(
	data: unknown,
	status = 200,
	extraHeaders: HeadersInit = {},
): Response {
	const headers = new Headers(extraHeaders);
	headers.set("Content-Type", "application/json; charset=utf-8");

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
): Response {
	const body: ApiErrorBody = {
		ok: false,
		error: {
			code,
			message,
			...(field ? { field } : {}),
		},
	};

	return jsonResponse(body, status, extraHeaders);
}
