# Learning OS

Single-user learning app. Next.js 16, React 19, strict TypeScript.

- Use the terms in `GLOSSARY.md` in code, UI, tests and commits.
- Hard-to-reverse decisions are in `docs/adr/`. Read the ones for the area you touch.
- Work is tracked in GitHub Issues (`gh issue view <n>`). The spec is in `docs/spec/`.
- `npm run check` runs everything CI runs, except browser tests (`npm run e2e`).
- This repo is PUBLIC. Never commit lesson content, notes, book text, personal details or secrets. Only the synthetic content in `fixtures/` belongs here.
- Reviewers also read `coding-standards.md`. Implementers do not need it.
