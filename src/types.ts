export interface Env extends Cloudflare.Env {
	TMDB_ACCESS_TOKEN: string;
	RAWG_API_KEY: string;
}

export type ValidationResult<T> =
	| { ok: true; value: T }
	| { ok: false; error: string; field?: string };

export interface ApiErrorBody {
	ok: false;
	error: {
		code: string;
		message: string;
		field?: string;
	};
}
