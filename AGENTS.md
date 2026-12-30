# AGENTS.md

Guidelines for coding agents working on this repository.

## Workflow

- When solving a task (feature, bug fix, investigation, etc.), first create an
  issue at <https://github.com/fillipe-gsm/paper2audio-web/issues> for
  tracking.
- Open a pull request for review after implementing the change.
- Only commit directly to `main` when explicitly instructed by the user.

## Coding style

- In functions with many branches, add a blank line before each `return`
  statement to make control flow easier to visualize.
- Refrain from creating huge commits; try to break them by semantic meaning, if
  possible. For instance, if the commit message were to have a "do this _and_
  that", there is a big chance you can have one commit for "this" and another
  for "that". Concrete examples include (i) change in docs, (ii) modeling
  changes etc. The expected granularity: one concept per commit, with
  dependency/build changes and documentation updates always standing alone —
  tests belong with the feature they cover.
- Use Conventional Commits style prefixes for commit messages (`feat:`,
  `fix:`, `docs:`, `build:`, `refactor:`, `test:`, `chore:`), matching the
  type of change.
