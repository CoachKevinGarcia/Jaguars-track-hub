# App reference

`jaguars-track-hub.html` is the whole Jaguars Track Hub app as one page, copied from the coach's
private Claude artifact on Nov 27, 2026 (version 80). It is the reference for how every screen
looks and behaves. It is not wired to Supabase and does not run as the live app from here.

- It expects the artifact's own database, so opened on its own it shows an empty team.
- No student names or marks are in this file. Last season's points list was removed on purpose;
  load it from the database behind sign-in, never from a file in this public repo.
- Roster, plans, sign-ups, marks, records and points all come from the database in the real app.
