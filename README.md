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
| `npm run content:check -- <vault path>` | Check every lesson, board and roadmap in a vault; lists what to fix |
| `npm run tree -- <file> [--write <vault path>]` | Read an outline file and report what was found; `--write` adds it to a vault as a new roadmap |
| `npm run db:update` | Generate a migration from `src/db/schema.ts` and apply it |
| `npm run db:migrate` | Apply the committed migrations. Production does this itself on each deployment |

The app applies migrations to a local PGlite folder by itself when it starts. Stop it before running a database command on that folder.

After editing a local vault, press **Refresh vault** on the Roadmap screen. In production a push to the vault does this by itself.

## Put it online

Follow [docs/deploy.md](docs/deploy.md).

## Logins

- **Log out everywhere:** put a new `BETTER_AUTH_SECRET` in the environment and restart or redeploy. Every login session ends at once.
- **Move to another GitHub account:** progress belongs to the learner, not to the GitHub account, so point the learner at the new one before logging in with it.
  1. Look up the new account's numeric ID, as described in `.env.example`.
  2. In the database: `update login_account set account_id = '<new ID>' where provider_id = 'github';`
  3. Set `ALLOWED_GITHUB_ID` to the new ID and `BETTER_AUTH_SECRET` to a new value, then restart or redeploy.
