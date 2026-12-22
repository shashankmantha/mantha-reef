import { randomBytes } from 'crypto';

/** A fresh nonce for each webview load, used by its Content Security Policy. */
export function createNonce(): string {
	return randomBytes(16).toString('base64');
}
