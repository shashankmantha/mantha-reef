# Mantha Reef

Mantha Reef is a VS Code extension that scans the code you have open for security problems, and pairs it with a local AI agent (Ollama on your machine or in Docker) that can answer questions about the code, start scans and explain findings. Nothing is sent to a cloud API.

It is built on the CheapSeek Native scaffold and borrows its severity model and malware indicators from Mantha Ray. Deep scans of a workspace through Mantha Ray's analysis container are planned.

> Static analysis can find strong evidence that something is wrong. It can never prove that code is safe.

## Status: scaffold (M0)

Working now:

- Chat panel and "Ask About Current File" against a local Ollama model, with chat sessions and model switching (from CheapSeek).
- Built-in rule engine with 8 starter rules: AWS keys, private keys, `eval` / `new Function`, `subprocess(..., shell=True)`, disabled TLS checks, mining pool URLs, dropper command lines and Defender exclusions.
- Findings appear as squiggles and in the Problems panel, on open and save, or with **Mantha Reef: Scan Current File**.
- Ignore a finding with `mantha-reef-ignore RULE_ID` on the same line or the line above (no id ignores every rule).
- `src/mantharay/contract.ts`: the parts of Mantha Ray's container contract Reef relies on (status order, progress and final line parsing, ClamAV limit filtering, partial targeted reports), with unit tests. Not wired to Docker yet.

Next: YAML rules and about 30 rules (M1 and M2), explaining findings in chat (M3), agent tool calling (M4), Ollama in Docker and Mantha Ray deep scans (M5).

## Requirements

- VS Code 1.90 or newer.
- For the chat: Ollama running locally (`ollama serve`) with a model pulled, for example `ollama pull qwen3` or `ollama pull llama3.1:8b`. Any Ollama model works; models with tool calling are recommended for the agent features that are coming.

## Development

```bash
npm install
npm run compile
npm run test:unit   # scanner and Mantha Ray contract tests, no VS Code needed
npm test            # full extension tests in a VS Code instance
```

Press F5 in VS Code to start an Extension Development Host.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `manthaReef.modelEndpoint` | `http://localhost:11434/api/chat` | Ollama chat endpoint |
| `manthaReef.modelName` | `deepseek-r1:7b` | Ollama model |
| `manthaReef.maxCharsPerFile` | `12000` | Characters per file sent to the model |
| `manthaReef.maxWorkspaceFiles` | `20` | Files sent for workspace questions |
| `manthaReef.maxTotalWorkspaceChars` | `80000` | Total characters sent for workspace questions |
| `manthaReef.scanner.scanOnOpenAndSave` | `true` | Scan files when opened or saved |
| `manthaReef.scanner.maxLines` | `20000` | Lines per file the rules check |
| `manthaReef.manthaRay.image` | `static-triage:core` | Mantha Ray image for deep scans (not used yet) |
