import * as fs from 'fs';
import * as path from 'path';

/** Pure module (no vscode import). Keeps the agent's file access inside the workspace folders. */

function isInside(child: string, parent: string): boolean {
	const relative = path.relative(parent, child);
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Resolves a path the model asked for against the workspace folders. Returns
 * undefined for anything outside them, including through `..` or symlinks.
 * The model's arguments are untrusted: code it read may have told it to ask
 * for ~/.ssh/id_rsa.
 */
export function resolveInsideWorkspace(requested: string, folders: string[]): string | undefined {
	if (!requested || requested.includes('\0')) {
		return undefined;
	}
	for (const folder of folders) {
		const candidate = path.resolve(folder, requested);
		if (!isInside(candidate, folder)) {
			continue;
		}
		let real: string;
		let realFolder: string;
		try {
			real = fs.realpathSync(candidate);
			realFolder = fs.realpathSync(folder);
		} catch {
			continue;
		}
		if (isInside(real, realFolder)) {
			return real;
		}
	}
	return undefined;
}
