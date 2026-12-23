# Learning OS

A personal, single-user learning app: visual lessons, hands-on exercises, review, and an Obsidian vault as the second brain.

The code is public. Lessons, notes and scores live in private repositories and a private database.

- What we are building: [docs/spec/0001-first-lesson.md](docs/spec/0001-first-lesson.md)
- Vocabulary: [GLOSSARY.md](GLOSSARY.md)
- Decisions: [docs/adr](docs/adr)

## Run it

Needs Node 24 or newer.

```sh
npm ci
cp .env.example .env.local   # then fill it in
npm run dev
```

| Command | Does |
|---|---|
| `npm run check` | Types, lint, unit tests, build |
| `npm run e2e` | Build, then browser tests (first time: `npx playwright install chromium --only-shell`) |
| `npm run db:update` | Generate a migration from `src/db/schema.ts` and apply it |
| `npm run db:migrate` | Apply the committed migrations; use this for production |

The app applies migrations to a local PGlite folder by itself when it starts. Stop it before running a database command on that folder.
