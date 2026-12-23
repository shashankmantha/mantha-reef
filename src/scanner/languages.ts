import * as path from 'path';

/** VS Code language ids by file extension, for files scanned without opening an editor. */
const BY_EXTENSION: Record<string, string> = {
	'.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
	'.jsx': 'javascriptreact',
	'.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
	'.tsx': 'typescriptreact',
	'.py': 'python', '.pyw': 'python',
	'.java': 'java', '.kt': 'kotlin', '.kts': 'kotlin',
	'.php': 'php', '.go': 'go', '.rb': 'ruby', '.rs': 'rust',
	'.cs': 'csharp', '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.cc': 'cpp', '.hpp': 'cpp',
	'.html': 'html', '.htm': 'html',
	'.sh': 'shellscript', '.bash': 'shellscript', '.zsh': 'shellscript',
	'.ps1': 'powershell', '.psm1': 'powershell',
	'.bat': 'bat', '.cmd': 'bat',
	'.json': 'json', '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'toml',
	'.env': 'dotenv', '.ini': 'ini', '.cfg': 'ini', '.conf': 'properties', '.properties': 'properties',
	'.xml': 'xml', '.sql': 'sql', '.vbs': 'vb',
};

export function languageForPath(filePath: string): string {
	const base = path.basename(filePath).toLowerCase();
	if (base === 'dockerfile') {
		return 'dockerfile';
	}
	if (base.startsWith('.env')) {
		return 'dotenv';
	}
	return BY_EXTENSION[path.extname(base)] ?? 'plaintext';
}

export const SCAN_INCLUDE_GLOB =
	'**/{*.js,*.mjs,*.cjs,*.jsx,*.ts,*.mts,*.cts,*.tsx,*.py,*.pyw,*.java,*.kt,*.kts,*.php,*.go,*.rb,*.rs,*.cs,*.c,*.h,*.cpp,*.cc,*.hpp,*.html,*.htm,*.sh,*.bash,*.zsh,*.ps1,*.psm1,*.bat,*.cmd,*.json,*.yml,*.yaml,*.toml,*.ini,*.cfg,*.conf,*.properties,*.xml,*.sql,*.vbs,.env,.env.*,Dockerfile}';

export const SCAN_EXCLUDE_GLOB =
	'**/{node_modules,dist,out,build,.git,.gradle,.idea,.vscode-test,bin,obj,target,coverage,.venv,venv,__pycache__,vendor}/**';
