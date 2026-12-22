import { Rule } from '../types';

/**
 * Starter rules. M1/M2 move these to YAML files and grow the set to ~30.
 * The malware-indicator rules are ported from Mantha Ray's plain_strings.py.
 */
export const BUILTIN_RULES: Rule[] = [
	{
		id: 'MR-SECRET-AWS-KEY',
		title: 'AWS access key id in source',
		severity: 'threat',
		cwe: 'CWE-798',
		languages: ['*'],
		pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
		explanation: 'An AWS access key id is hardcoded. Anyone with the source can use it.',
		fix: 'Revoke the key, then load credentials from the environment or a secrets manager.',
	},
	{
		id: 'MR-SECRET-PRIVATE-KEY',
		title: 'Private key block in source',
		severity: 'threat',
		cwe: 'CWE-321',
		languages: ['*'],
		pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
		explanation: 'A private key is embedded in the file.',
		fix: 'Remove it from the repository and its history, rotate it, and load it from a secure store.',
	},
	{
		id: 'MR-JS-EVAL',
		title: 'Dynamic code execution with eval or new Function',
		severity: 'suspicious',
		cwe: 'CWE-95',
		languages: ['javascript', 'typescript', 'javascriptreact', 'typescriptreact'],
		pattern: /\b(?:eval\s*\(|new\s+Function\s*\()/,
		explanation: 'Running strings as code lets attacker-controlled input execute arbitrary JavaScript.',
		fix: 'Parse data with JSON.parse or use a lookup table instead of building code.',
	},
	{
		id: 'MR-PY-SHELL-TRUE',
		title: 'subprocess call with shell=True',
		severity: 'suspicious',
		cwe: 'CWE-78',
		languages: ['python'],
		pattern: /\bsubprocess\.\w+\([^)]*shell\s*=\s*True/,
		explanation: 'With shell=True, any user input in the command can inject extra shell commands.',
		fix: 'Pass the command as a list of arguments and leave shell=False.',
	},
	{
		id: 'MR-TLS-VERIFY-OFF',
		title: 'TLS certificate verification disabled',
		severity: 'suspicious',
		cwe: 'CWE-295',
		languages: ['*'],
		pattern: /\bverify\s*=\s*False\b|rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/,
		explanation: 'Without certificate checks, anyone on the network path can read or change the traffic.',
		fix: 'Keep verification on; point it at a custom CA bundle if you need one.',
	},
	{
		id: 'MR-IOC-MINER-POOL',
		title: 'Cryptocurrency mining pool address',
		severity: 'threat',
		languages: ['*'],
		pattern: /stratum\+(?:tcp|ssl|tls):\/\//i,
		explanation: 'Mining pool URLs in a project usually mean a hidden cryptominer.',
	},
	{
		id: 'MR-IOC-LOLBIN',
		title: 'Command often used by malware droppers',
		severity: 'suspicious',
		languages: ['*'],
		pattern: /\b(?:powershell(?:\.exe)?\s+-(?:e|en|enc|encodedcommand|w|windowstyle|nop)\b|certutil(?:\.exe)?\s+-urlcache|bitsadmin(?:\.exe)?\s+\/transfer|vssadmin(?:\.exe)?\s+delete|mshta(?:\.exe)?\s)/i,
		explanation: 'This command line is a common way for malicious code to download payloads or hide activity.',
	},
	{
		id: 'MR-IOC-DEFENDER-EXCLUSION',
		title: 'Changes Microsoft Defender settings',
		severity: 'threat',
		languages: ['*'],
		pattern: /\b(?:Add-MpPreference|Set-MpPreference)\b[^\n]*(?:Exclusion|DisableRealtimeMonitoring)/i,
		explanation: 'Adding Defender exclusions or turning off real-time protection is a typical malware step.',
	},
];
