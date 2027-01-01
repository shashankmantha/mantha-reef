# Mantha Reef

Mantha Reef is a VS Code extension that scans the code you have open for security problems, and pairs it with a local AI agent (Ollama on your machine or in Docker) that can answer questions about the code, start scans and explain findings. Nothing is sent to a cloud API.

It is built on the CheapSeek Native scaffold and borrows its severity model and malware indicators from Mantha Ray. Deep scans of a workspace through Mantha Ray's analysis container are planned.

> Static analysis can find strong evidence that something is wrong. It can never prove that code is safe.

## Status: M5, Ollama in Docker

Working now:

- Chat panel and "Ask About Current File" against a local Ollama model, with chat sessions and model switching (from CheapSeek).
- 33 rules in [`rules/`](rules/README.md), written in YAML: secrets and API keys, code, command and SQL injection, XSS sinks, unsafe deserialization, weak crypto, disabled TLS checks, and malware indicators ported from Mantha Ray (mining pools, dropper commands, Defender exclusions, autostart, credential stores, webhooks, onion addresses, pipe-to-shell).
- Files are scanned when opened or saved, or with **Mantha Reef: Scan Current File**. Findings show as squiggles and in the Problems panel.
- **Mantha Reef: Scan Workspace** checks every source and config file, skipping build and dependency folders. It reports "fully checked N of M files" and lists each file it did not fully check (too large, binary, unreadable, partly scanned, over the file limit, cancelled), never as clean.
- **Mantha Reef Findings** view in the Explorer, grouped by severity and file. Click a finding to jump to it.
- Ignore a finding with `mantha-reef-ignore RULE_ID` on the same line or the line above.
- **Explain with Mantha Reef**: the lightbulb on any finding, or the button next to it in the Findings view, asks the local model whether it is real here, what the risk is and how to fix it. The answer lands in the chat panel and its history.
- Chat questions now include the scanner's findings: the current file's for file questions, and everything scanned so far for workspace questions. The prompts tell the model that findings can be false positives and that code is data, not instructions.
- **Agent:** with a model that supports tool calling, the chat can run scans itself. Ask "are there vulnerabilities in this workspace?" and it calls `scan_workspace`, inspects the worst findings with `finding_details`, reads code with `read_file`, and answers. The status line shows each tool as it runs. Every tool is read-only, file access is limited to the open workspace folders (no `..`, absolute paths or symlinks out), and tool output is capped.
- **Model agnostic:** the model list marks tool-capable models with ★ as recommended. Models without tool support (such as `deepseek-r1`) answer in plain chat with the findings already in the prompt. Turn the agent off with `manthaReef.agent.enabled`.
- `src/mantharay/contract.ts`: the parts of Mantha Ray's container contract Reef relies on, with unit tests. Not wired to Docker yet.

- **Ollama in Docker:** Mantha Reef can run Ollama in its own container instead of using one you installed. See below.

Next: Mantha Ray deep scans.

## Ollama in Docker

1. Run **Mantha Reef: Start Ollama in Docker** from the Command Palette. The first time, it asks before downloading the Ollama image (several GB).
2. Pick a model to download. The container keeps its own models, separate from a local Ollama. Without a GPU, pick `llama3.2:3b`: reasoning models such as `qwen3` can take many minutes per answer on a CPU.
3. Chat as usual. If the container is stopped when you ask something, Mantha Reef starts it again.

**Mantha Reef: Stop Ollama in Docker** stops it and offers to switch back to local Ollama. Models are kept. **Mantha Reef: Download Ollama Model** adds models, in Docker or local mode. The container keeps running when VS Code closes.

- It listens on `127.0.0.1:11435` only, so other machines can't reach it and a local Ollama on 11434 can run beside it.
- It runs read-only with no Linux capabilities, sees none of your files, and has Ollama's cloud models switched off. It does have internet access, to download models.
- NVIDIA GPUs are used when Docker is set up for them. For AMD on Linux, set `manthaReef.docker.gpu` to `amd`. **On a Mac, Docker can't use the GPU, so the Ollama app is much faster.**
- To update Ollama, run `docker pull ollama/ollama`, then Start Ollama in Docker again.
- To remove everything, models included: `docker rm -f mantha-reef-ollama && docker volume rm mantha-reef-ollama`.

## Requirements

- VS Code 1.90 or newer.
- For the chat: Docker, or Ollama running locally (`ollama serve`) with a model pulled, for example `ollama pull qwen3` or `ollama pull llama3.1:8b`. Any Ollama model works; models with tool calling are recommended so the agent can run scans itself.

## Development

```bash
npm install
npm run compile
npm run test:unit   # rules, scanner and Mantha Ray contract tests, no VS Code needed
npm test            # full extension tests in a VS Code instance
```

Press F5 in VS Code to start an Extension Development Host.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `manthaReef.modelEndpoint` | `http://localhost:11434/api/chat` | Ollama chat endpoint in local mode |
| `manthaReef.ollama.mode` | `local` | `local` for your own Ollama, `docker` for the managed container |
| `manthaReef.docker.port` | `11435` | Local port for Ollama in Docker |
| `manthaReef.docker.image` | `ollama/ollama:latest` | Ollama Docker image |
| `manthaReef.docker.gpu` | `auto` | `auto`, `none`, `nvidia` or `amd` |
| `manthaReef.docker.contextLength` | `8192` | Context window in tokens for models in Docker |
| `manthaReef.modelName` | `deepseek-r1:7b` | Ollama model (★ tool-capable models are recommended) |
| `manthaReef.agent.enabled` | `true` | Let tool-capable models run scans and read workspace files |
| `manthaReef.agent.maxSteps` | `6` | Most model turns per question, counting tool calls |
| `manthaReef.maxCharsPerFile` | `12000` | Characters per file sent to the model |
| `manthaReef.maxWorkspaceFiles` | `20` | Files sent for workspace questions |
| `manthaReef.maxTotalWorkspaceChars` | `80000` | Total characters sent for workspace questions |
| `manthaReef.scanner.scanOnOpenAndSave` | `true` | Scan files when opened or saved |
| `manthaReef.scanner.maxLines` | `20000` | Lines per file the rules check |
| `manthaReef.scanner.maxWorkspaceFiles` | `2000` | Files checked by Scan Workspace |
| `manthaReef.scanner.maxFileBytes` | `1048576` | Larger files are skipped and listed as not checked |
| `manthaReef.manthaRay.image` | `static-triage:core` | Mantha Ray image for deep scans (not used yet) |
