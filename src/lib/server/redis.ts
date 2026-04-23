import { Redis } from "@upstash/redis";
import { env } from "$env/dynamic/private";

// Vercel KV integration exposes KV_* while local/dev often uses UPSTASH_*.
const redisUrl = env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL;
const redisToken = env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN;

if (!redisUrl || !redisToken) {
    throw new Error(
        "Missing Redis REST credentials. Set UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN or KV_REST_API_URL/KV_REST_API_TOKEN."
    );
}

const redis = new Redis({ url: redisUrl, token: redisToken });

export const QUEUE_USERS_KEY = "queue:users";

export default redis;

