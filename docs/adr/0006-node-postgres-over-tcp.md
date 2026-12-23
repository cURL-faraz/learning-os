# 6. Production talks to Neon with node-postgres

The app uses `pg` over TCP, not Neon's own HTTP or WebSocket driver. Vercel's Fluid compute keeps a function alive across requests, so a small pool is reused, and Neon recommends plain TCP pooling there. `attachDatabasePool` closes idle connections before a function is suspended.

`pg` supports interactive transactions, which login needs (a refused account must undo the learner row written just before). It also works with any Postgres, so browser tests run the same driver against a PGlite server.

Consequence: the app must run on Vercel's Node runtime with Fluid compute on (the default). `DATABASE_URL` should be Neon's pooled address. On classic serverless or edge functions, switch to the WebSocket driver in `src/db/open.ts`.
