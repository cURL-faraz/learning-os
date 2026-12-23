# 5. Postgres everywhere, PGlite locally

Production is Neon Postgres. Development and tests use PGlite, a Postgres that runs in-process, so no Docker is needed. `DATABASE_URL` picks the driver. Migrations are generated files, additive by default. A migration that drops or rewrites data is a one-way door and needs the learner's approval.
