# Jaguars Track Hub: Supabase setup

## Files
- `supabase/supabase-setup.sql` - all tables, security rules, photo storage, team chat room and coach logins. Paste into the SQL Editor once.
- `supabase/functions/accounts/index.ts` - the "accounts" Edge Function (first-time password setup, coach password reset, removing a login).
- `app/jaguars-config.js` - the project URL and publishable key go here.
- `app/jaguars-data.js` - every app screen reads and saves through this file.
- `supabase/supabase-update-1.sql` - adds what the Track Hub app (`index.html`) saves: results, plans, roll, sign-up answers, submitted times, points, records. Run it once after the first SQL.
- `app/jaguars-db.js` - the sign-in screen, and the link between `index.html` and Supabase.

## Steps in the Supabase dashboard
1. New project: name it `jaguars-track-hub`, pick a West US region, set a database password (keep it in your own password manager), Create.
2. SQL Editor > New query > paste all of `supabase-setup.sql` > Run. The results show each coach's one-time setup code.
3. Authentication > Sign In / Providers: turn off "Allow new users to sign up", Save. (Accounts are made only with a setup code.)
4. Edge Functions > Deploy a new function > Via Editor: name it `accounts`, paste `index.ts`, Deploy. Open the function's settings, turn off "Verify JWT", Save.
5. Project Settings > API Keys: copy the Project URL and the Publishable key into `app/jaguars-config.js`. Never use the secret / service_role key in the app.
6. SQL Editor > New query > paste all of `supabase-update-1.sql` > Run. It should end with "Update 1 done".

## Putting the app online (GitHub Pages)
1. On GitHub, open the repository > Settings > Pages.
2. Source: Deploy from a branch. Branch: `track-hub-app`, folder `/ (root)`. Save.
3. After a minute or two the page shows the app's address (https://coachkevingarcia.github.io/...). Open it on any phone or computer.

## How logins work
- A coach adds a person to the roster. Their username is their first and last name (a number is added if two match), and their page shows a 6-character setup code under Login.
- The person opens the app, taps first-time setup, enters username + setup code, and picks a password (8+ characters). The code then stops working.
- Forgot password: any coach sets a temporary password; the person can change it after signing in.
- Usernames like `Coach Kevin` sign in as-is (capitals and spaces don't matter).

## Not in yet
- Video in chat (Cloudflare, next step). Photos work now (10 MB max).
- Phone push notifications (needs a small sender function after the app is live). Settings are already saved per person.

## App updates
Phones check `version.json` when the app opens or comes back on screen. When its `build` differs from `JAG_BUILD` in `index.html`, the app refreshes its files and reloads by itself. Change both to the same new value with every release.

## Team video (Cloudflare R2)
Clips sent in Chat go to a private Cloudflare R2 bucket (`jaguars-video`). The `video` Edge Function hands out one-time upload links and short watch links, only for chats the person can post in or read. Athletes can send 5 clips a day (Pacific time); coaches have no limit. Clips are up to 1 minute and converted on the phone to 1080p HD (H.264 MP4 where the phone can), so every phone plays them. R2 deletes clips after 3 weeks.

Setup: save the repo secrets `CLOUDFLARE_API_TOKEN` (an R2 account API token with Admin Read & Write) and `CLOUDFLARE_ACCOUNT_ID`, then run the "Set up team video (Cloudflare R2)" workflow. It makes the bucket, its upload and delete rules, saves the R2 keys in Supabase's function secrets and tests everything.
