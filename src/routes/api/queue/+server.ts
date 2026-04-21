import { parseEmail } from "$lib/email";
import { dequeueUser, enqueueUser, listQueueUsers } from "$lib/server/queue";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";

function queuePayload(queue: { email: string; joinedAt: number }[]) {
    return {
        queue,
        count: queue.length
    };
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
    try {
        const body = await request.json();
        return typeof body === "object" && body ? body : null;
    } catch {
        return null;
    }
}

function parseEmailFromInput(value: unknown) {
    if (typeof value !== "string") {
        return { ok: false as const, message: "Email is required." };
    }

    return parseEmail(value);
}

export const GET: RequestHandler = async () => {
    try {
        const queue = await listQueueUsers();
        return json(queuePayload(queue));
    } catch (error) {
        return json(
            { message: error instanceof Error ? error.message : "Unable to load queue." },
            { status: 500 }
        );
    }
};

export const POST: RequestHandler = async ({ request }) => {
    try {
        const body = await readBody(request);
        const parsedEmail = parseEmailFromInput(body?.email);

        if (!parsedEmail.ok) {
            return json({ message: parsedEmail.message }, { status: 400 });
        }

        const result = await enqueueUser(parsedEmail.email);
        const queue = await listQueueUsers();

        return json({
            message: result.added ? "Added to queue." : "Already in queue.",
            user: result.user,
            ...queuePayload(queue)
        });
    } catch (error) {
        return json(
            { message: error instanceof Error ? error.message : "Unable to update queue." },
            { status: 500 }
        );
    }
};

export const DELETE: RequestHandler = async ({ request, url }) => {
    try {
        const body = await readBody(request);
        const candidate = body?.email ?? url.searchParams.get("email");
        const parsedEmail = parseEmailFromInput(candidate);

        if (!parsedEmail.ok) {
            return json({ message: parsedEmail.message }, { status: 400 });
        }

        const removed = await dequeueUser(parsedEmail.email);
        const queue = await listQueueUsers();

        return json({
            message: removed ? "Removed from queue." : "User was not in queue.",
            removed,
            ...queuePayload(queue)
        });
    } catch (error) {
        return json(
            { message: error instanceof Error ? error.message : "Unable to update queue." },
            { status: 500 }
        );
    }
};
