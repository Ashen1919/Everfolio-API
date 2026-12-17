import { logEvent } from "./response";
import type { Env } from "./types";

export type RateLimitCategory = "search" | "trending" | "details";

const RATE_LIMIT_PERIOD_SECONDS = 60;

export interface RateLimitCheckResult {
	allowed: boolean;
	retryAfterSeconds?: number;
}

function getClientKey(request: Request): string {
	const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
	if (cfIp) {
		return cfIp;
	}

	const forwardedFor = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
	if (forwardedFor) {
		return forwardedFor;
	}

	return "shared";
}

function getLimiterForCategory(
	category: RateLimitCategory,
	env: Env,
): RateLimit | undefined {
	if (category === "search") {
		return env.SEARCH_RATE_LIMITER;
	}
	return env.CATALOG_RATE_LIMITER;
}

/**
 * Enforces Cloudflare Workers Rate Limiting for the given route category.
 * Fails open on binding errors so an internal rate-limiter issue does not break the API.
 */
export async function checkRateLimit(
	request: Request,
	category: RateLimitCategory,
	env: Env,
	requestId?: string,
): Promise<RateLimitCheckResult> {
	const limiter = getLimiterForCategory(category, env);
	if (!limiter) {
		return { allowed: true };
	}

	const key = `${category}:${getClientKey(request)}`;

	try {
		const { success } = await limiter.limit({ key });
		if (!success) {
			logEvent("warn", "rate_limit_exceeded", {
				requestId,
				category,
			});
			return {
				allowed: false,
				retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS,
			};
		}
		return { allowed: true };
	} catch {
		logEvent("warn", "rate_limiter_error_fail_open", {
			requestId,
			category,
		});
		return { allowed: true };
	}
}
