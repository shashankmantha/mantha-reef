# Change Log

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
