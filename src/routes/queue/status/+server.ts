import { dev } from "$app/environment";
import { parseEmail } from "$lib/email";
import { getQueuePosition } from "$lib/server/queue";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";

const PROD_ORIGIN = "https://systems.client.kvznmx.com";
const DEV_ORIGIN = "http://localhost:5174";

function getAllowedOrigin(origin: string | null): string | null {
    if (!origin) {
        return null;
    }

    if (origin === PROD_ORIGIN) {
        return origin;
    }

    if (dev && origin === DEV_ORIGIN) {
        return origin;
    }

    return null;
}

function createCorsHeaders(origin: string | null): Headers {
    const headers = new Headers({
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin"
    });

    if (origin) {
        headers.set("Access-Control-Allow-Origin", origin);
    }

    return headers;
}

export const OPTIONS: RequestHandler = async ({ request }) => {
    const allowedOrigin = getAllowedOrigin(request.headers.get("origin"));

    if (request.headers.get("origin") && !allowedOrigin) {
        return new Response(null, {
            status: 403,
            headers: createCorsHeaders(null)
        });
    }

    return new Response(null, {
        status: 204,
        headers: createCorsHeaders(allowedOrigin)
    });
};

export const GET: RequestHandler = async ({ request, url }) => {
    const origin = request.headers.get("origin");
    const allowedOrigin = getAllowedOrigin(origin);
    const headers = createCorsHeaders(allowedOrigin);

    if (origin && !allowedOrigin) {
        return json({ message: "Origin not allowed." }, { status: 403, headers });
    }

    const userEmail = url.searchParams.get("userEmail");
    if (!userEmail) {
        return json({ message: "userEmail query parameter is required." }, { status: 400, headers });
    }

    const parsedEmail = parseEmail(userEmail);
    if (!parsedEmail.ok) {
        return json({ message: parsedEmail.message }, { status: 400, headers });
    }

    try {
        const position = await getQueuePosition(parsedEmail.email);
        return json(position, { headers });
    } catch (error) {
        return json(
            { message: error instanceof Error ? error.message : "Unable to read queue status." },
            { status: 500, headers }
        );
    }
};

