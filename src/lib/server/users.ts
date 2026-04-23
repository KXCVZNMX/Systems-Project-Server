import { normalizeEmail } from "$lib/email";
import { ObjectId } from "mongodb";
import { getMongoDb } from "./mongodb";

const USERS_COLLECTION = process.env.MONGODB_USERS_COLLECTION ?? "users";

type MongoUserDocument = {
    _id: ObjectId;
    email?: unknown;
    name?: unknown;
    image?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
};

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type UserProfile = {
    id: string;
    email: string | null;
    name: string | null;
    image: string | null;
    createdAt: string | null;
    updatedAt: string | null;
};

export type UserQueueProfile = {
    email: string;
    name: string | null;
    image: string | null;
};

function toOptionalString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function toOptionalIsoDate(value: unknown): string | null {
    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === "string" || typeof value === "number") {
        const date = new Date(value);
        if (!Number.isNaN(date.getTime())) {
            return date.toISOString();
        }
    }

    return null;
}

function mapUserDocument(document: MongoUserDocument): UserProfile {
    return {
        id: document._id.toHexString(),
        email: toOptionalString(document.email),
        name: toOptionalString(document.name),
        image: toOptionalString(document.image),
        createdAt: toOptionalIsoDate(document.createdAt),
        updatedAt: toOptionalIsoDate(document.updatedAt)
    };
}

function toQueueProfile(user: UserProfile): UserQueueProfile | null {
    if (!user.email) {
        return null;
    }

    return {
        email: normalizeEmail(user.email),
        name: user.name,
        image: user.image
    };
}

async function getUsersCollection() {
    const db = await getMongoDb();
    return db.collection<MongoUserDocument>(USERS_COLLECTION);
}

export async function getUserByEmail(email: string): Promise<UserProfile | null> {
    const users = await getUsersCollection();

    const normalizedEmail = normalizeEmail(email);
    const exactDocument = await users.findOne({ email: normalizedEmail });
    if (exactDocument) {
        return mapUserDocument(exactDocument);
    }

    // Fallback for legacy records that were stored with mixed-case emails.
    const emailMatcher = new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i");
    const caseInsensitiveDocument = await users.findOne({ email: { $regex: emailMatcher } });

    return caseInsensitiveDocument ? mapUserDocument(caseInsensitiveDocument) : null;
}

export async function getQueueProfileByEmail(email: string): Promise<UserQueueProfile | null> {
    const user = await getUserByEmail(email);
    return user ? toQueueProfile(user) : null;
}

export async function getQueueProfilesByEmails(
    emails: string[]
): Promise<Record<string, UserQueueProfile>> {
    const normalizedEmails = [...new Set(emails.map(normalizeEmail).filter(Boolean))];

    if (normalizedEmails.length === 0) {
        return {};
    }

    const users = await getUsersCollection();
    const emailMatchers = normalizedEmails.map((email) => new RegExp(`^${escapeRegex(email)}$`, "i"));
    const documents = await users
        .find({ email: { $in: emailMatchers } })
        .project<MongoUserDocument>({ _id: 1, email: 1, name: 1, image: 1 })
        .toArray();

    const profiles: Record<string, UserQueueProfile> = {};

    for (const document of documents) {
        const user = mapUserDocument(document);
        const profile = toQueueProfile(user);

        if (profile) {
            profiles[profile.email] = profile;
        }
    }

    return profiles;
}

export async function getUserById(id: string): Promise<UserProfile | null> {
    if (!ObjectId.isValid(id)) {
        return null;
    }

    const users = await getUsersCollection();
    const document = await users.findOne({ _id: new ObjectId(id) });

    return document ? mapUserDocument(document) : null;
}

export async function listUsers(limit = 50): Promise<UserProfile[]> {
    const users = await getUsersCollection();

    const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
    const documents = await users.find().sort({ createdAt: -1 }).limit(safeLimit).toArray();

    return documents.map(mapUserDocument);
}
