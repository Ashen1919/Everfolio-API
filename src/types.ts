export type Env = Omit<Cloudflare.Env, "ENVIRONMENT" | "ALLOWED_ORIGINS"> & {
	TMDB_ACCESS_TOKEN: string;
	RAWG_API_KEY: string;
	ENVIRONMENT?: string;
	ALLOWED_ORIGINS?: string;
};

export type ProviderName = "tmdb" | "rawg";

export type ProviderResult =
	| { ok: true; data: unknown }
	| { ok: false; status: 500 | 502; code: string; message: string };

export type ValidationResult<T> =
	| { ok: true; value: T }
	| { ok: false; error: string; field?: string };

export interface ApiErrorBody {
	ok: false;
	error: {
		code: string;
		message: string;
		field?: string;
		requestId?: string;
	};
}
