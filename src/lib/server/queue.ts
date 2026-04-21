import { QUEUE_USERS_KEY, default as redis } from "$lib/redis";

export type QueueUser = {
    email: string;
    joinedAt: number;
};

export async function listQueueUsers(): Promise<QueueUser[]> {
    const rows = await redis.zrange(QUEUE_USERS_KEY, 0, -1, "WITHSCORES");
    const queue: QueueUser[] = [];

    for (let index = 0; index < rows.length; index += 2) {
        const email = rows[index];
        const joinedAt = Number(rows[index + 1] ?? Date.now());
        queue.push({ email, joinedAt });
    }

    return queue;
}

export async function enqueueUser(email: string): Promise<{ added: boolean; user: QueueUser }> {
    const fallbackJoinedAt = Date.now();
    const added = await redis.zadd(QUEUE_USERS_KEY, "NX", fallbackJoinedAt, email);
    const storedJoinedAt = Number((await redis.zscore(QUEUE_USERS_KEY, email)) ?? fallbackJoinedAt);

    return {
        added: added === 1,
        user: {
            email,
            joinedAt: storedJoinedAt
        }
    };
}

export async function dequeueUser(email: string): Promise<boolean> {
    const removed = await redis.zrem(QUEUE_USERS_KEY, email);
    return removed === 1;
}
