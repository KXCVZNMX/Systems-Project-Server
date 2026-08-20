import { normalizeEmail, parseEmail } from "$lib/email";
import { dequeueUser, enqueueUser, listQueueUsers } from "$lib/server/queue";
import { getUserByEmail } from "$lib/server/users";
import { announce } from "$lib/server/tts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";

type QueueEntry = { email: string; joinedAt: number };
type EnrichedQueueEntry = QueueEntry & { name: string | null; image: string | null };
type QueueProfile = { email: string; name: string | null; image: string | null };

async function getQueueProfileByEmail(email: string): Promise<QueueProfile | null> {
    const user = await getUserByEmail(email);

    if (!user?.email) {
        return null;
    }

    return {
        email: normalizeEmail(user.email),
        name: user.name,
        image: user.image
    };
}

async function getQueueProfilesByEmails(emails: string[]): Promise<Record<string, QueueProfile>> {
    const profiles = await Promise.all(
        [...new Set(emails)].map(async (email) => {
            const profile = await getQueueProfileByEmail(email);
            return profile ? [normalizeEmail(email), profile] : null;
        })
    );

    return Object.fromEntries(profiles.filter((entry): entry is [string, QueueProfile] => !!entry));
}

async function queuePayload(queue: QueueEntry[]) {
    try {
        const profiles = await getQueueProfilesByEmails(queue.map((user) => user.email));
        const enrichedQueue: EnrichedQueueEntry[] = queue.map((user) => {
            const profile = profiles[normalizeEmail(user.email)];
            return {
                ...user,
                name: profile?.name ?? null,
                image: profile?.image ?? null
            };
        });

        return {
            queue: enrichedQueue,
            count: enrichedQueue.length
        };
    } catch {
        // Do not fail queue operations when profile enrichment is unavailable.
        return {
            queue: queue.map((user) => ({ ...user, name: null, image: null })),
            count: queue.length
        };
    }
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

async function getScannedUserProfile(email: string) {
    try {
        return await getQueueProfileByEmail(email);
    } catch {
        return null;
    }
}

export const GET: RequestHandler = async ({ url }) => {
    try {
        const queue = await listQueueUsers();
        const payload = await queuePayload(queue);

        const emailParam = url.searchParams.get("email");
        if (!emailParam) {
            return json(payload);
        }

        const parsedEmail = parseEmail(emailParam);
        if (!parsedEmail.ok) {
            return json({ ...payload, message: parsedEmail.message }, { status: 400 });
        }

        const scannedUser = await getScannedUserProfile(parsedEmail.email);
        return json({ ...payload, scannedUser });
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

        const prevQueue = await listQueueUsers();
        const result = await enqueueUser(parsedEmail.email);
        const queue = await listQueueUsers();
        const payload = await queuePayload(queue);
        const scannedUser = await getScannedUserProfile(parsedEmail.email);

        // Detect whether the head-of-queue changed and announce the new head
        const prevHead = prevQueue[0]?.email ?? null;
        const newHead = queue[0]?.email ?? null;

        if (newHead && prevHead !== newHead) {
            const headEntry = payload.queue[0];
            const displayName = headEntry?.name ?? headEntry?.email ?? parsedEmail.email;
            // Log for debugging (visible regardless of TTS enabled)
            console.log(`Head changed: ${prevHead ?? 'none'} -> ${newHead} (${displayName})`);
            // Announce in background (will be a no-op if TTS_ANNOUNCE not set)
            announce(`Attention: ${displayName} is now first in the queue.`).catch(() => {});
        }

        return json({
            message: result.added ? "Added to queue." : "Already in queue.",
            user: result.user,
            scannedUser,
            ...payload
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

        // Capture queue before removal so we can detect whether the head changed
        const prevQueue = await listQueueUsers();
        const prevHead = prevQueue[0]?.email ?? null;

        const removed = await dequeueUser(parsedEmail.email);
        const queue = await listQueueUsers();
        const payload = await queuePayload(queue);
        const scannedUser = await getScannedUserProfile(parsedEmail.email);
        const newHead = queue[0]?.email ?? null;

        // If we removed the previous head and there is a new head, announce them
        if (removed && newHead !== prevHead && payload.count > 0) {
            const headEntry = payload.queue[0];
            const displayName = headEntry?.name ?? headEntry?.email ?? parsedEmail.email;
            console.log(`Head changed (DELETE): ${prevHead ?? 'none'} -> ${newHead} (${displayName})`);
            announce(`Attention: ${displayName} is now first in the queue.`).catch(() => {});
        }

        return json({
            message: removed ? "Removed from queue." : "User was not in queue.",
            removed,
            scannedUser,
            ...payload
        });
    } catch (error) {
        return json(
            { message: error instanceof Error ? error.message : "Unable to update queue." },
            { status: 500 }
        );
    }
};
