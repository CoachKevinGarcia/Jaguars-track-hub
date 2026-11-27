# Jaguars Track Hub: Supabase setup

## Files
- `supabase/supabase-setup.sql` - all tables, security rules, photo storage, team chat room and coach logins. Paste into the SQL Editor once.
- `supabase/functions/accounts/index.ts` - the "accounts" Edge Function (first-time password setup, coach password reset, removing a login).
- `app/jaguars-config.js` - the project URL and publishable key go here.
- `app/jaguars-data.js` - every app screen reads and saves through this file.

## Steps in the Supabase dashboard
1. New project: name it `jaguars-track-hub`, pick a West US region, set a database password (keep it in your own password manager), Create.
2. SQL Editor > New query > paste all of `supabase-setup.sql` > Run. The results show each coach's one-time setup code.
3. Authentication > Sign In / Providers: turn off "Allow new users to sign up", Save. (Accounts are made only with a setup code.)
4. Edge Functions > Deploy a new function > Via Editor: name it `accounts`, paste `index.ts`, Deploy. Open the function's settings, turn off "Verify JWT", Save.
5. Project Settings > API Keys: copy the Project URL and the Publishable key into `app/jaguars-config.js`. Never use the secret / service_role key in the app.

## How logins work
- A coach adds a person to the roster; the app shows a 6-character setup code for them.
- The person opens the app, taps first-time setup, enters username + setup code, and picks a password (8+ characters). The code then stops working.
- Forgot password: any coach sets a temporary password; the person can change it after signing in.
- Usernames like `Coach Kevin` sign in as-is (capitals and spaces don't matter).

## Not in yet
- Video in chat (Cloudflare, next step). Photos work now (10 MB max).
- Phone push notifications (needs a small sender function after the app is live). Settings are already saved per person.
