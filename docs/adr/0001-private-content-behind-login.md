# 1. Lessons are rendered on the server behind login

Lessons are private while the code is public. Prebuilt static pages would have public URLs, so lesson pages are rendered on the server after the access guard passes. Parsed content is cached and refreshed when the vault changes, which keeps pages fast.

Consequence: no lesson content in build output, client bundles of public pages, or logs.
