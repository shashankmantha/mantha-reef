# Change Log

## Unreleased (M5, Ollama in Docker)

- Start and Stop Ollama in Docker: Mantha Reef creates and manages one hardened container, reachable from this machine only, with models kept in a Docker volume. Local Ollama stays the default.
- Download Ollama Model: pulls a model with progress, in Docker or local mode, and selects it.
- Fixed: answers that took more than 5 minutes, common on a CPU, failed with "fetch failed". Mantha Reef now waits until the model is done.
- Suggested models now start with llama3.2:3b, which is much faster on a CPU than qwen3.
- New settings: manthaReef.ollama.mode and manthaReef.docker.port, image, gpu and contextLength. They can only be set for the user, so a repository can't choose which image runs.

## Unreleased (M4)

- Agent: tool-capable Ollama models can call five read-only tools (scan_file, scan_workspace, list_findings, finding_details, read_file) while answering chat questions. The chat status shows each tool call.
- File access from tools is confined to the workspace folders, with symlinks resolved, and capped at 200 lines and 12,000 characters per result.
- The model list checks Ollama's /api/show capabilities and marks tool-capable models as recommended. Other models fall back to plain chat, also if Ollama answers that a model does not support tools.
- New settings: manthaReef.agent.enabled and manthaReef.agent.maxSteps.

## Unreleased (M3)

- Explain with Mantha Reef: a quick fix on every finding and an inline button in the Findings view. The model gets the finding, the rule's explanation and the code around it, and answers with a verdict, the risk and a fix.
- File and workspace chat prompts now include scanner findings, capped and sorted by severity, with a note that code is untrusted data.
- The chat panel is now a single panel that is reused and keeps its state when hidden.

## Unreleased (M2)

- Rules moved from code into YAML files in `rules/`, with a validating loader, and grown from 8 to 33.
- Every rule carries match and no-match examples, which the unit tests run.
- New Scan Workspace command with a coverage headline and a list of files not fully checked.
- New Mantha Reef Findings view in the Explorer, grouped by severity and file.
- Findings now stay listed after a file is closed, and are removed when the file is deleted.

## 0.0.1 (unreleased)

- Scaffolded from CheapSeek Native and renamed to Mantha Reef (`manthaReef.*` commands and settings).
- Chat webview now sends a Content Security Policy with a per-load script nonce.
- Built-in rule engine with 8 starter rules, shown as diagnostics, plus ignore comments.
- Mantha Ray integration contract module and unit tests.
- Publisher id fixed to `shashankmantha` (the old value had a space).
