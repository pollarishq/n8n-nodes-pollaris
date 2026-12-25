import { createHmac, timingSafeEqual } from 'crypto';

const TOLERANCE_SECONDS = 300;

/** Standard Webhooks: HMAC-SHA256 over `{id}.{timestamp}.{raw body}`. */
export function verifySignature(
	secret: string,
	headers: Record<string, string | string[] | undefined>,
	rawBody: Buffer,
	nowSeconds: number = Date.now() / 1000,
): boolean {
	const id = headers['webhook-id'];
	const timestamp = headers['webhook-timestamp'];
	const signatures = headers['webhook-signature'];
	if (typeof id !== 'string' || typeof timestamp !== 'string' || typeof signatures !== 'string') {
		return false;
	}
	if (!/^\d+$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) {
		return false;
	}

	const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
	if (key.length === 0) return false;
	const digest = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody);
	const expected = Buffer.from(`v1,${digest.digest('base64')}`);

	// Two signatures are sent while a rotated secret is still valid; either one may match.
	return signatures.split(' ').some((signature) => {
		const given = Buffer.from(signature);
		return given.length === expected.length && timingSafeEqual(given, expected);
	});
}
