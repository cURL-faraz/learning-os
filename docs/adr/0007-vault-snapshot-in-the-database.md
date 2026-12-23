# 7. The last good vault snapshot is kept in the database

Reading the vault from GitHub on every page would be slow, and lessons must stay readable when GitHub or the token fails. So a refresh reads all vault files at one commit and stores them as one row per content source, with the commit and the last failure. A refresh happens on GitHub's push webhook, on a manual refresh, and the first time a source is used.

On Vercel, each server instance keeps the parsed vault in memory. Every request reads the row's commit (one small query) and only loads and parses the files when the commit is new. So a refresh on one instance reaches all of them on their next request, a restart does not call GitHub, and one page never mixes two commits.

Why not Next's data cache with `revalidateTag`: a failed background refresh could only be logged, not shown to the learner. Entries can also be dropped at any time and are limited in size, and boards are large.

Consequences: the database holds a copy of private content, protected like the learner's progress. The vault stays the owner: the row is never edited and can be deleted at any time. Parsed content is never stored, so a new parser version needs no clean-up.
