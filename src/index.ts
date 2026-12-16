
interface Env {
  TMDB_ACCESS_TOKEN: string;
  RAWG_API_KEY: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    // Check Worker health and secret configuration.
    if (path === "/health") {
      return jsonResponse({
        ok: true,
        service: "everfolio-api",
        providers: {
          tmdb: Boolean(env.TMDB_ACCESS_TOKEN),
          rawg: Boolean(env.RAWG_API_KEY),
        },
      });
    }

    // Test TMDB connection.
    if (path === "/api/test/tmdb") {
      if (!env.TMDB_ACCESS_TOKEN) {
        return jsonResponse({ error: "TMDB token is not configured" }, 500);
      }

      try {
        const response = await fetch(
          "https://api.themoviedb.org/3/trending/movie/day",
          {
            headers: {
              Authorization: `Bearer ${env.TMDB_ACCESS_TOKEN}`,
              Accept: "application/json",
            },
          }
        );

        if (!response.ok) {
          return jsonResponse({
            ok: false,
            provider: "TMDB",
            upstreamStatus: response.status,
          }, 502);
        }

        const data = await response.json();

        return jsonResponse({
          ok: true,
          provider: "TMDB",
          message: "TMDB connection successful",
          data,
        });
      } catch {
        return jsonResponse({
          ok: false,
          provider: "TMDB",
          error: "Unable to connect to TMDB",
        }, 502);
      }
    }

    // Test RAWG connection.
    if (path === "/api/test/rawg") {
      if (!env.RAWG_API_KEY) {
        return jsonResponse({ error: "RAWG API key is not configured" }, 500);
      }

      try {
        const rawgUrl = new URL("https://api.rawg.io/api/games");
        rawgUrl.searchParams.set("key", env.RAWG_API_KEY);
        rawgUrl.searchParams.set("page_size", "1");

        const response = await fetch(rawgUrl.toString());

        if (!response.ok) {
          return jsonResponse({
            ok: false,
            provider: "RAWG",
            upstreamStatus: response.status,
          }, 502);
        }

        const data = await response.json();

        return jsonResponse({
          ok: true,
          provider: "RAWG",
          message: "RAWG connection successful",
          data,
        });
      } catch {
        return jsonResponse({
          ok: false,
          provider: "RAWG",
          error: "Unable to connect to RAWG",
        }, 502);
      }
    }

    return jsonResponse({ error: "Endpoint not found" }, 404);
  },
};
