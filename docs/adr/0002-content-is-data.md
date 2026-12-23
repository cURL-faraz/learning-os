# 2. Lessons are Markdown with typed blocks, owned by the vault

A lesson is a Markdown file that reads well in Obsidian. Visuals, exercises and questions are fenced blocks holding YAML, checked against a schema. The app never executes code from the vault on the server; exercise code runs only in the learner's browser.

The app reads through a **content source** with two implementations: a local folder (development, tests) and a GitHub repository (production). Each kind of data has one owner: the vault owns lessons, boards and roadmaps; Postgres owns progress, attempts, scores and highlights.
