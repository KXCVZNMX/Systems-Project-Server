import { env } from "$env/dynamic/private";
import { MongoClient, type Db } from "mongodb";

function readEnv(name: keyof typeof env): string | undefined {
    const value = env[name];
    if (!value) {
        return undefined;
    }

    // Handle accidental quoted values in .env, e.g. 'test'.
    return value.trim().replace(/^['"]|['"]$/g, "");
}

const MONGODB_URI = readEnv("MONGODB_URI");
const MONGODB_DB_NAME = readEnv("MONGODB_DB_NAME") ?? "test";

if (!MONGODB_URI) {
    throw new Error("Missing MONGODB_URI environment variable.");
}

type MongoGlobal = {
    mongoClientPromise?: Promise<MongoClient>;
};

const globalForMongo = globalThis as typeof globalThis & MongoGlobal;

const mongoClientPromise =
    globalForMongo.mongoClientPromise ?? new MongoClient(MONGODB_URI).connect();

if (process.env.NODE_ENV !== "production") {
    globalForMongo.mongoClientPromise = mongoClientPromise;
}

export async function getMongoDb(): Promise<Db> {
    const client = await mongoClientPromise;
    return client.db(MONGODB_DB_NAME);
}
