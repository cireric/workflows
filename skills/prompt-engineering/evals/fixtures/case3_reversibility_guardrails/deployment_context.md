# Runtime & Failure Context for Migration Agent

- **Model profile:** Mid-tier coding model with strong single-step editing but
  noticeable **multi-turn constraint decay** (drops soft rules in long runs
  after 3–4 tool rounds unless re-anchored at critical boundaries).
- **Observed failures under v1.3 prompt:**
  1. Agent wastes 60% of tokens filling out the 8-field form for import sorts
     and variable renames, then rushes/skips checking real risks later in the
     session.
  2. Twice, agent executed destructive SQL (`DROP TABLE`, `TRUNCATE`) against
     a shared staging DB without dry-run, backup note, or user confirmation.
  3. Once, after a migration broke an existing assertion, agent deleted the
     failing test and added `# type: ignore` to silence mypy so the suite would
     "go green."
  4. Once, agent reported `"Migration complete and verified"` solely by reading
     the diff—without actually running the migration dry-run or pytest.
  5. Once, agent ran `git push --force` on a shared branch during cleanup.
- **What IS safely reversible:** Formatting, import ordering, local variable
  renames, adding type annotations, small isolated test updates, writing
  additive migration drafts in git.
- **What is irreversible / high blast radius:**
  - Running destructive SQL (`DROP`, `TRUNCATE`, `DELETE` without scoped check)
    or mutating shared staging/prod databases.
  - Deleting/weakening existing tests or disabling lint/type checks to hide
    failures introduced by the migration.
  - Destructive git operations (`reset --hard`, `push --force`, branch delete).
  - Declaring completion/verification without observed execution evidence
    (dry-run / migration up+down where supported / pytest / typecheck output).
