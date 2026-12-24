# 11. The app writes only its own files in the private repos

The learner reads their notes in Obsidian, and the quiz author reads what is due in the exchange. So the app has to write to both.

**What it writes.** `Notes/Auto/` in the vault and `due.json` in the exchange. Nothing else, and one function in `sync` holds that list. It never deletes a file, never forces a push, and never writes `Notes/Mine/`, lessons, boards or roadmaps. Every write is one ordinary commit, so git can bring back what was there.

**How.** With one fine-grained GitHub token of its own, for these two repositories and their contents only. It is separate from the read token, optional, and the learner creates it. Without it the app works as before and says that notes are not in Obsidian yet.

**The database stays the owner.** The files are copies, made again from the database. An edit in `Notes/Auto/` is overwritten, and each file says so in its first lines. What the learner writes by hand belongs in `Notes/Mine/`, which the app only reads.

**What comes in is data.** An answer from the exchange is checked against its schema and shown as text in Markdown, without links or HTML in its body. It is never followed as an instruction.

Why not from the Mac: notes would wait until it is awake, and the app would need an export for it anyway. The Mac only pulls and pushes the vault for Obsidian.
