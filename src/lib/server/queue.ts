import { QUEUE_USERS_KEY, default as redis } from "$lib/server/redis";

export type QueueUser = {
    email: string;
    joinedAt: number;
};

export async function listQueueUsers(): Promise<QueueUser[]> {
    const emails = await redis.zrange<string[]>(QUEUE_USERS_KEY, 0, -1);
    const scoreResults = emails.length ? await redis.zmscore(QUEUE_USERS_KEY, emails) : [];
    const scores = scoreResults ?? [];

    return emails.map((email, index) => ({
        email,
        joinedAt: Number(scores[index] ?? Date.now())
    }));
}

export async function enqueueUser(email: string): Promise<{ added: boolean; user: QueueUser }> {
    const fallbackJoinedAt = Date.now();
    const existingScores = await redis.zmscore(QUEUE_USERS_KEY, [email]);
    const existingJoinedAt = existingScores?.[0];

    if (typeof existingJoinedAt === "number") {
        return {
            added: false,
            user: {
                email,
                joinedAt: existingJoinedAt
            }
        };
    }

    await redis.zadd(QUEUE_USERS_KEY, { score: fallbackJoinedAt, member: email });

    return {
        added: true,
        user: {
            email,
            joinedAt: fallbackJoinedAt
        }
    };
}

export async function dequeueUser(email: string): Promise<boolean> {
    const removed = await redis.zrem(QUEUE_USERS_KEY, email);
    return removed === 1;
}

export async function getQueuePosition(email: string): Promise<number> {
    const rank = await redis.zrank(QUEUE_USERS_KEY, email);
    return typeof rank === "number" ? rank + 1 : -1;
}
