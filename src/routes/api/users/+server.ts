import { parseEmail } from "$lib/email";
import { getUserByEmail, getUserById, listUsers } from "$lib/server/users";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";

function parseLimit(value: string | null): number {
    const parsed = Number(value);

    if (!Number.isFinite(parsed)) {
        return 50;
    }

    return Math.min(200, Math.max(1, Math.trunc(parsed)));
}

export const GET: RequestHandler = async ({ url }) => {
    try {
        const emailParam = url.searchParams.get("email");
        const idParam = url.searchParams.get("id");

        if (emailParam && idParam) {
            return json(
                { message: "Use either email or id for lookup, not both." },
                { status: 400 }
            );
        }

        if (emailParam) {
            const parsedEmail = parseEmail(emailParam);
            if (!parsedEmail.ok) {
                return json({ message: parsedEmail.message }, { status: 400 });
            }

            const user = await getUserByEmail(parsedEmail.email);
            return json({ user });
        }

        if (idParam) {
            const user = await getUserById(idParam);
            if (!user) {
                return json({ message: "User not found." }, { status: 404 });
            }

            return json({ user });
        }

        const limit = parseLimit(url.searchParams.get("limit"));
        const users = await listUsers(limit);
        return json({ users, count: users.length });
    } catch (error) {
        return json(
            {
                message: error instanceof Error ? error.message : "Unable to load users."
            },
            { status: 500 }
        );
    }
};

