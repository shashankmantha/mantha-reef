# Mantha Reef rules

Each `.yaml` file here is a list of rules. Every file in this folder is loaded at startup, in name order, and a rule id may appear only once.

```yaml
- id: MR-EXAMPLE            # required, MR- plus capitals, digits and dashes
  title: Short name         # required
  severity: suspicious      # required: threat, suspicious or info (Mantha Ray's levels)
  cwe: CWE-78               # optional
  languages: [python]       # required: VS Code language ids, or ['*'] for all
  pattern: '\bos\.system\(' # required, JavaScript regex, matched one line at a time
  flags: i                  # optional: any of i, m, s, u
  unless: 'safe_wrapper'    # optional: drop the finding if this also matches the line
  explanation: Why it matters.  # required
  fix: What to do instead.      # optional
  examples:                 # required by the tests: at least one of each
    match: ['os.system("ls " + d)']
    noMatch: ['subprocess.run(["ls", d])']
```

Write patterns in single quotes so backslashes stay as typed; a single quote inside is written `''`.

`npm run test:unit` checks that every rule loads, compiles, and matches its `match` examples but none of its `noMatch` examples.

In code, `mantha-reef-ignore MR-EXAMPLE` on the same line or the line above hides that rule there; without an id it hides every rule.
