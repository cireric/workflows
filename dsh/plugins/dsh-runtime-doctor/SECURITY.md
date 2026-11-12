# Security Policy

`dsh-runtime-doctor` is a read-only diagnostic bundle. Its own security
properties are part of the product:

- no file writes, directory creation, deletion, or mtime changes;
- no subprocess execution (`gh`, `git`, shell, etc.);
- no network access, port probing, MCP startup, or plugin execution;
- all direct audited reads go through the shared `src/core/fs-safe.js`
  containment helper (`lstat → realpath → containment`, symlink rejection,
  size caps); package inventory may follow a pnpm `node_modules` symlink only
  to read that package's `package.json`, and link/file/workspace dependencies
  are reported as `plugin-workspace-runtime`;
- secrets are emitted only as kind, length, process-local HMAC fingerprint,
  redacted path, and line number.

## Reporting a vulnerability

Do not open a public issue for a vulnerability that could expose credentials,
session content, or a path-escape primitive. Report it privately to the
maintainer once a repository channel exists; for the current local-test stage,
contact the workspace owner directly.

Include:

- affected action (`plugin_check`, `security_audit`, `session_health`);
- whether the issue is a read escape, secret disclosure, false pass, or
  denial of service;
- a minimal reproducer using synthetic files, never real credentials.

## Out of scope

- A local attacker who can already replace files during a scan (TOCTOU) is
  not fully modeled; `O_NOFOLLOW` plus realpath containment reduce but do not
  eliminate that window.
- Windows ACL inspection is reported as `skipped(platform)` rather than
  guessed.
- `security_audit` reports suspicious capabilities, not a malware verdict.
