# Go live

For one person, in a browser, about once. You need a GitHub account that owns this repository, and a terminal for one command. Everything here fits Vercel's and Neon's free plans.

Before you start: the version you want online must be on the `main` branch. Vercel deploys only `main` (`vercel.json`).

Keep a private note open for the values you collect. Never put them in this repository.

## 1. Create the Vercel project

1. Log in to [vercel.com](https://vercel.com) with GitHub and open [vercel.com/new](https://vercel.com/new).
2. Select this repository. If it is not listed, let the Vercel GitHub App see it first.
3. Keep every setting as it is, add no variables, and select **Deploy**.
4. **This first deployment fails, and should.** Its log lists the variables that are still missing, or says that `VERCEL_ENV` is missing. Step 5 covers both.

## 2. Note the site address

1. In the project, open **Settings > Domains**.
2. Copy the address that ends in `.vercel.app`. With `https://` in front and nothing after it, this is your **site address**, for example `https://my-app.vercel.app`. (*)
3. Open **Settings > Environments > Production** and check that **Branch Tracking** says `main`.

Do not use the longer address of a single deployment: it changes every time.

## 3. Add the database

1. Open [vercel.com/marketplace/neon](https://vercel.com/marketplace/neon) and select **Install**.
2. Choose **Create New Neon Account**, then your team. Select **Continue** whenever the screen offers it.
3. Under **Configuration and Plan**: pick the region in **US East (N. Virginia / Washington, D.C.)**, where Vercel runs the app by default. Turn **Auth** off (the app has its own login). Choose the free plan. (*)
4. Select **Create**, then **Continue**.
5. On **Connect a Project**, choose this project. Under **Environments**, keep **Production**, clear **Preview**, and do not add **Development**. Leave **Sensitive** on if it is shown. Leave **Custom Prefix** empty. Leave both boxes under **Create database branch for deployment** clear.
6. Select **Connect**.

This sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for you. Do not copy or edit them.

## 4. Create the GitHub login

1. On GitHub: your picture > **Settings** > **Developer settings** > **OAuth apps** > **New OAuth App** (the first time: **Register a new application**).
2. Fill in:
   - **Application name**: anything. It is public.
   - **Homepage URL**: the site address.
   - **Authorization callback URL** (some screens call it **Redirect URI**): the site address followed by `/api/auth/callback/github`.
   - Leave the other options as they are.
3. Select **Register application**.
4. Copy the **Client ID**. Select **Generate a new client secret** and copy the secret straight away.

## 5. Add the variables

In the Vercel project, open **Environment Variables**. Add these five. For each one, select only the **Production** environment, keep the type **Secret**, and select **Save**.

| Name | Value |
|---|---|
| `BETTER_AUTH_URL` | The site address, such as `https://my-app.vercel.app` |
| `BETTER_AUTH_SECRET` | What this prints in a terminal: `openssl rand -base64 32` |
| `GITHUB_CLIENT_ID` | The client ID from step 4 |
| `GITHUB_CLIENT_SECRET` | The client secret from step 4 |
| `ALLOWED_GITHUB_ID` | Your numeric GitHub ID: open `https://api.github.com/users/<your GitHub name>` and copy the number after `"id"` |

Optional: `ASK_TELEGRAM_CHAT`, the username of the Telegram chat or bot that answers your questions, without the `@`. With it, a parked question gets an **Ask on Telegram** button. It opens that chat with the question typed in. You press Send there yourself.

On the same page, check that **Enable access to System Environment Variables** is selected.

## 6. Deploy again

1. Open **Deployments**, then the **...** menu of the newest deployment, and select **Redeploy**. Confirm with **Redeploy**.
2. Wait until it is ready. If it fails, the log names the variable to fix. Fix it and redeploy: a changed variable only counts from the next deployment.

## 7. Four checks

1. Open the site address in a private window. You see the login page, not lessons.
2. Log in with GitHub. You land on Today.
3. In the private window, open the site address followed by `/roadmap`. You are sent to the login page.
4. In a terminal, put your site address in place of `https://my-app.vercel.app`. Each of the three answers must have a line `content-security-policy` that contains `sandbox allow-scripts`. This policy keeps exercise code away from your data. The third address does not exist, and must carry it too. Repeat this check after every deployment that changes `next.config.ts`, `src/security` or `src/runner`.

   ```
   for path in frame.html pyodide-314.0.8/pyodide.mjs nope; do
     curl -sI "https://my-app.vercel.app/runner/$path" | grep -i content-security-policy
   done
   ```

If GitHub says the redirect address does not match, compare the callback URL (step 4) with `BETTER_AUTH_URL`, letter by letter. If the app refuses you, check `ALLOWED_GITHUB_ID`.

## Connect the vault

Do this when your vault is a private GitHub repository. Until then the app runs without lessons and the Roadmap screen says **No vault connected yet**.

1. On GitHub: your picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens** > **Generate new token**. Under **Repository access** choose **Only select repositories** and pick the vault. Under **Permissions** add **Contents** with **Read-only** access. Copy the token.
2. Make a secret in a terminal: `openssl rand -hex 32`
3. In the Vercel project, open **Environment Variables** and add these three for **Production** only. A deployment stops if only some of them are set.

| Name | Value |
|---|---|
| `VAULT_REPOSITORY` | The vault as `owner/name` |
| `VAULT_READ_TOKEN` | The token from step 1 |
| `VAULT_WEBHOOK_SECRET` | The secret from step 2 |

   Add `VAULT_BRANCH` only if the vault does not use `main`. Do not set `VAULT_FOLDER`; it is for a laptop.

4. Redeploy, as in step 6 above.
5. In the vault repository: **Settings** > **Webhooks** > **Add webhook**. **Payload URL**: the site address followed by `/api/content/webhook`. **Content type**: `application/json`. **Secret**: the one from step 2. Keep **Just the push event**.
6. Open the Roadmap screen. It says when the vault was last read and lists anything to fix.

When the token expires, the app keeps the last content it read and says so on the Roadmap screen.

## Notes in Obsidian, and the exchange

Do this after the vault is connected. Without it the app works as before, and Notes says **Your notes are not in Obsidian yet**. The app writes only `Notes/Auto/` in the vault and `due.json` in the exchange ([ADR 11](adr/0011-writing-to-the-private-repos.md)).

1. On GitHub: your picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens** > **Generate new token**. This is a second token: keep the read token as it is.
2. Under **Repository access** choose **Only select repositories** and pick two: the vault and the exchange.
3. Under **Permissions** add **Contents** with **Read and write** access, and nothing else. Copy the token.
4. In the Vercel project, open **Environment Variables** and add these for **Production** only:

| Name | Value |
|---|---|
| `NOTES_WRITE_TOKEN` | The token from step 3 |
| `EXCHANGE_REPOSITORY` | The exchange as `owner/name`. Leave it out to have only the notes |
| `QUIZ_TIME_ZONE` | Optional. The time zone in which the dates of the quizzes are days, such as `Europe/Paris`. UTC without it |

5. Redeploy, as in step 6 above.
6. In the exchange repository: **Settings** > **Webhooks** > **Add webhook**, with the same address, content type and secret as for the vault. If you no longer have the secret, make a new one and put it in both webhooks and in `VAULT_WEBHOOK_SECRET`, then redeploy. Without this webhook answers and quizzes still arrive, up to 15 minutes later and only while you use the app. Opening `/quiz` looks for a quiz at once.
7. Open the app, wait a minute, and open Notes. At the bottom it says when your notes were last written.

If the exchange or the vault protects its `main` branch, the app must be allowed to push to it.

When the token expires, Notes says so. Nothing is lost: the notes are in the database, and are written once a new token is there.

### On the Mac

This keeps the vault folder that Obsidian opens the same as the one on GitHub. It uses the git login that is already on the Mac.

It sends **everything** in the folder to GitHub, also `.obsidian`, except what the file `.gitignore` in the vault names. These lines belong there:

```
.obsidian/workspace*.json
.trash/
.DS_Store
.obsidian/plugins/*/data.json
```

The first one changes at every click. The last one holds the settings of plugins, and some plugins keep an API key there. A file that GitHub already has stays there, also in its history: replace a key that was sent.

1. In Terminal, go to the vault folder and run `git push`. If it asks for a password or fails, solve that first: the job cannot answer questions.
2. Go to the folder of this repository and run, with the path of your vault: `scripts/vault-sync install <vault folder>`. If lines are missing in `.gitignore`, it installs and sends nothing. It shows the lines and every file that would be sent, and prints the command that adds the lines and goes on (`install --add-ignores`). It also stops, and says what to do, when a file of that kind is staged, is in a commit that was not pushed, or is let through by another rule, and when GitHub cannot be reached. Otherwise it syncs once and says how that went.
3. Is the vault in Documents, on the Desktop or in iCloud Drive? Then macOS asks whether `bash` may read that folder, or refuses without asking. If the log says that it may not, allow `/bin/bash` in **System Settings > Privacy & Security > Full Disk Access**, or better, move the vault to your home folder.

It then syncs every two minutes. When the same lines were changed on both sides, or a file on the Mac would be replaced, it stops, changes nothing, and writes **Vault sync stopped.md** in the vault with what to do. It does the same when git itself stops working, which can happen after an update of macOS, and when GitHub could not be reached for three days.

To see whether it works and when the last good sync was, run the `status` command that the installation prints: `"$HOME/Library/Application Support/Learning OS/vault-sync" status`. Use it after you move the vault, because then there is no place for that file; install it again with the new folder.

To end it, run the same command with `uninstall` instead of `status`. After an update of the script, install it again.

## What happens on each deployment

- **Only `main` is deployed.** Branches that contain `vercel.json` get no preview: without a login there is nothing to see. The database variables are for Production only, so a preview started by hand cannot reach your data.
- **Before the build**, `scripts/prepare-deployment.ts` checks every variable, then applies new database migrations through the direct address. If either fails, the build stops and the version that was live stays live.
- **A migration that fails** is undone completely, together with any others in the same deployment. Fix it on `main` and push.
- **If migrations succeed but the build then fails**, the old version runs on the new tables. That is why migrations only add things ([ADR 5](adr/0005-database.md)).
- **Two builds at once** take turns: the second waits up to a minute for the first, then finds nothing left to do. If it waits longer it stops with code `55P03`. Redeploy it.
- **Going back to an older version** does not undo its migrations.

## Not confirmed

Followed once in December 2026, with the project made through Vercel's API instead of step 1: the address was there before the first deployment, and the first deployment with all variables set worked. Not seen on screen, and marked (*) above:

- Vercel documents that a failed first deployment still creates the project, but not that **Settings > Domains** already shows the address then. If it does not, finish step 3, add the variables with a guess (`https://<project name>.vercel.app`), redeploy, and correct `BETTER_AUTH_URL` and the GitHub app if the real address differs.
- The exact name of the free plan on Neon's plan screen.

Also not stated in the documentation: whether system environment variables are on for a new project (if not, the build stops and says so), and whether GitHub shows the client secret again later. Assume it does not.

## Sources

- Vercel: [import and production branch](https://vercel.com/docs/git), [first deployment](https://vercel.com/docs/deployments/environments#first-deployment), [domains](https://vercel.com/docs/domains/working-with-domains), [environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables), [system variables](https://vercel.com/docs/environment-variables/system-environment-variables), [redeploy](https://vercel.com/docs/deployments/managing-deployments#redeploy-a-project), [which branches deploy](https://vercel.com/docs/project-configuration/git-configuration), [build command](https://vercel.com/docs/project-configuration/vercel-json#buildcommand), [regions](https://vercel.com/docs/functions/configuring-functions/region)
- Neon: [Vercel integration and its variables](https://neon.com/docs/guides/vercel-managed-integration), [free plan](https://neon.com/docs/introduction/plans), [pooled and direct addresses](https://neon.com/docs/connect/connection-pooling)
- GitHub: [create an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app), [client secret](https://docs.github.com/en/apps/creating-github-apps/writing-code-for-a-github-app/building-a-login-with-github-button-with-a-github-app), [look up a user](https://docs.github.com/en/rest/users/users#get-a-user)
