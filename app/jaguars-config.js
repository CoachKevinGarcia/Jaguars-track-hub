// Jaguars Track Hub : Supabase connection
// Paste your two values from Supabase > Project Settings > API Keys (or Data API).
// Both are meant to be public: the security rules in the database keep data safe.
// Never put the "secret" or "service_role" key here.

export const SUPABASE_URL = "https://qgfiswvzgtnqpzxcryic.supabase.co";            // looks like https://abcdxyz.supabase.co
export const SUPABASE_PUBLIC_KEY = "sb_publishable_oo61Lhp5q2T-7XaCmu43Fg_CqjpPnnA"; // starts with sb_publishable_ (or the old "anon" key)

// Logins are usernames; this turns them into the hidden login address.
// Must match LOGIN_DOMAIN in supabase/functions/accounts/index.ts
export const LOGIN_DOMAIN = "jvhs-track.app";
