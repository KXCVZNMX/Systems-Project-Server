const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ParsedEmail = { ok: true; email: string } | { ok: false; message: string };

export function normalizeEmail(value: string): string {
    return value.trim().toLowerCase();
}

export function parseEmail(value: string): ParsedEmail {
    const email = normalizeEmail(value);

    if (!email) {
        return { ok: false, message: "Scan a QR code before managing queue membership." };
    }

    if (!EMAIL_REGEX.test(email)) {
        return { ok: false, message: "The scanned QR value must be a valid email address." };
    }

    return { ok: true, email };
}
