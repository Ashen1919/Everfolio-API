import { describe, it, expect } from "vitest";
import {
	MAX_MEDIA_ID,
	MAX_PAGE,
	MAX_SEARCH_LENGTH,
	MAX_URL_LENGTH,
	validateMediaId,
	validatePage,
	validateQueryParams,
	validateSearchQuery,
	validateUrlLength,
} from "../src/validation";

describe("Stage 2: Input validation", () => {
	describe("validateUrlLength", () => {
		it("accepts a normal URL", () => {
			const res = validateUrlLength("https://api.example.com/api/movies/search?q=dune");
			expect(res.ok).toBe(true);
		});

		it("rejects URLs exceeding MAX_URL_LENGTH", () => {
			const longQuery = "a".repeat(MAX_URL_LENGTH);
			const res = validateUrlLength(`https://api.example.com/api/movies/search?q=${longQuery}`);
			expect(res.ok).toBe(false);
		});
	});

	describe("validateQueryParams", () => {
		it("accepts allowed parameters", () => {
			const params = new URLSearchParams("q=inception&page=2");
			const res = validateQueryParams(params, ["q", "page"]);
			expect(res.ok).toBe(true);
		});

		it("rejects unexpected parameters", () => {
			const params = new URLSearchParams("q=inception&api_key=evil");
			const res = validateQueryParams(params, ["q", "page"]);
			expect(res.ok).toBe(false);
		});

		it("rejects duplicate parameters", () => {
			const params = new URLSearchParams("q=one&q=two");
			const res = validateQueryParams(params, ["q", "page"]);
			expect(res.ok).toBe(false);
		});
	});

	describe("validateSearchQuery", () => {
		it("trims and preserves legitimate search queries", () => {
			const res = validateSearchQuery("  Spider-Man: Into the Spider-Verse  ");
			expect(res).toEqual({ ok: true, value: "Spider-Man: Into the Spider-Verse" });
		});

		it("rejects missing, empty, or whitespace-only queries", () => {
			expect(validateSearchQuery(null).ok).toBe(false);
			expect(validateSearchQuery("").ok).toBe(false);
			expect(validateSearchQuery("   ").ok).toBe(false);
		});

		it("rejects queries shorter than 2 characters", () => {
			expect(validateSearchQuery("a").ok).toBe(false);
			expect(validateSearchQuery("  a  ").ok).toBe(false);
		});

		it("rejects queries exceeding 100 characters", () => {
			const tooLong = "x".repeat(MAX_SEARCH_LENGTH + 1);
			expect(validateSearchQuery(tooLong).ok).toBe(false);
		});

		it("rejects control characters", () => {
			expect(validateSearchQuery("dune\u0000").ok).toBe(false);
			expect(validateSearchQuery("dune\n").ok).toBe(false);
		});
	});

	describe("validateMediaId", () => {
		it("accepts positive integers", () => {
			expect(validateMediaId("1")).toEqual({ ok: true, value: 1 });
			expect(validateMediaId("550")).toEqual({ ok: true, value: 550 });
		});

		it("rejects zero, negative, decimals, leading zeros, and non-numeric IDs", () => {
			for (const bad of ["0", "-1", "1.5", "01", "12abc", "1e5", ""]) {
				expect(validateMediaId(bad).ok).toBe(false);
			}
		});

		it("rejects IDs above MAX_MEDIA_ID", () => {
			expect(validateMediaId(String(MAX_MEDIA_ID + 1)).ok).toBe(false);
		});
	});

	describe("validatePage", () => {
		it("defaults to 1 when omitted", () => {
			expect(validatePage(null)).toEqual({ ok: true, value: 1 });
		});

		it("accepts valid page numbers up to MAX_PAGE", () => {
			expect(validatePage("1")).toEqual({ ok: true, value: 1 });
			expect(validatePage(String(MAX_PAGE))).toEqual({ ok: true, value: MAX_PAGE });
		});

		it("rejects invalid or out-of-range page numbers", () => {
			for (const bad of ["", "0", "-2", "1.5", "01", "abc", String(MAX_PAGE + 1)]) {
				expect(validatePage(bad).ok).toBe(false);
			}
		});
	});
});
