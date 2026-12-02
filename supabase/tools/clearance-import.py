#!/usr/bin/env python3
"""Turn a CIF Home Campus clearance download (CSV or XLSX) into an encrypted SQL run.

  python3 clearance-import.py <download> <public-key.pem> <out-dir> [--map col=field ...] [--dry]

Writes <out-dir>/clearances.key.enc and clearances.sql.enc for run-private-sql.yml
(mode=run, name=clearances). Student data never goes into the repo as plain text.
--dry prints the column mapping and counts only (no names).
Fields: sid, first, last, name, grade, gender, status, cleared, cleared_on, expires_on.
Also kept: Sport (in details), birthdate, and parent / emergency contacts (in contacts).
Coaches only, like the rest of the clearance list. A student listed twice keeps their cleared row
(or the one with the latest physical).
"""
import csv, io, json, os, re, subprocess, sys, tempfile, base64, datetime

ALIASES = {
    "sid": ["schoolstudentid", "studentid", "studentidnumber", "id", "idnumber", "studentnumber", "sid", "permid", "studentno", "localid"],
    "first": ["first", "firstname", "studentfirstname", "fname", "givenname"],
    "last": ["last", "lastname", "studentlastname", "lname", "surname"],
    "name": ["name", "student", "studentname", "fullname", "athlete", "athletename"],
    "grade": ["grade", "gradelevel", "gr", "grd", "class"],
    "gender": ["gender", "sex", "mf"],
    "status": ["status", "clearancestatus", "clearance", "athleticclearance", "eligibility", "eligibilitystatus", "cleared"],
    "cleared_on": ["physicaldate", "cleareddate", "clearancedate", "dateclearedon", "datecleared", "approveddate", "approvedon"],
    "expires_on": ["expires", "expiration", "expirationdate", "expiresdate", "expireson", "physicalexpiration", "physicalexpires"],
}

CONTACT = re.compile(r"^(parent(\d)|guardian(\d)?|emergencycontact|emergency)(firstname|lastname|mobile|cell|phone|email|relationship)$")
CFIELD = {"firstname": "first", "lastname": "last", "cell": "mobile"}

def key(h):
    return re.sub(r"[^a-z0-9]", "", h.lower())

def read_rows(path):
    if path.lower().endswith((".xlsx", ".xlsm")):
        import openpyxl
        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).active
        rows = [["" if v is None else str(v).strip() for v in r] for r in ws.iter_rows(values_only=True)]
    else:
        raw = open(path, "rb").read().decode("utf-8-sig", "replace")
        delim = "\t" if "\t" in raw.splitlines()[0] else ","
        rows = [[c.strip() for c in r] for r in csv.reader(io.StringIO(raw), delimiter=delim)]
    rows = [r for r in rows if any(r)]
    # header = first row with 2+ known columns
    for i, r in enumerate(rows[:15]):
        if sum(1 for h in r if any(key(h) in v for v in ALIASES.values())) >= 2:
            return r, rows[i + 1:]
    raise SystemExit("Couldn't find the header row")

def norm_date(v):
    v = (v or "").strip()
    if not v: return None
    for f in ("%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%m/%d/%Y %I:%M %p", "%m/%d/%Y %H:%M"):
        try: return datetime.datetime.strptime(v, f).date().isoformat()
        except ValueError: pass
    return None

def norm_grade(v):
    v = (v or "").strip().lower()
    for p, g in (("fr", 9), ("so", 10), ("jr", 11), ("ju", 11), ("sr", 12), ("se", 12)):
        if v.startswith(p): return g
    n = re.sub(r"\D", "", v)
    return int(n) if n and 9 <= int(n) <= 12 else None

def norm_gender(v):
    v = (v or "").strip().lower()
    if re.match(r"^(m|male|boy|b)\b", v): return "M"
    if re.match(r"^(f|female|girl|g|w)\b", v): return "F"
    return None

def is_cleared(v):
    v = (v or "").strip().lower()
    if not v: return None
    parts = [p.strip() for p in v.split(";")]
    if "cleared" in parts: return not any("expired" in p for p in parts)
    if re.search(r"not|pending|incomplete|denied|expired|missing|in progress|waiting|\bno\b|review", v): return False
    if re.search(r"clear|approved|complete|yes|eligible|^y$|^true$", v): return True
    return None

def q(v):
    return "null" if v is None else "'" + str(v).replace("'", "''") + "'"

def main():
    a = sys.argv[1:]
    dry = "--dry" in a; a = [x for x in a if x != "--dry"]
    maps = {}
    if "--map" in a:
        i = a.index("--map"); maps = dict(m.split("=", 1) for m in a[i + 1:]); a = a[:i]
    src, pub, out = (a + [None, None, None])[:3]
    head, rows = read_rows(src)
    col = {}
    for i, h in enumerate(head):
        f = maps.get(h) or next((k for k, v in ALIASES.items() if key(h) in v), None)
        if f and f not in col: col[f] = i
    if "sid" not in col: raise SystemExit("No student ID column. Columns: " + ", ".join(head))
    get = lambda r, f: (r[col[f]] if f in col and col[f] < len(r) else "").strip()
    best = {}
    for r in rows:
        sid = re.sub(r"\s+", "", get(r, "sid")).split("@")[0]
        if not sid: continue
        rank = (is_cleared(get(r, "status")) is True, norm_date(get(r, "cleared_on")) or "")
        if sid.lower() not in best or rank > best[sid.lower()][0]: best[sid.lower()] = (rank, sid, r)
    vals = []
    for _, sid, r in best.values():
        first, last = get(r, "first"), get(r, "last")
        if not (first or last) and get(r, "name"):
            n = get(r, "name")
            if "," in n: last, first = [x.strip() for x in n.split(",", 1)]
            else: first, _, last = n.partition(" ")
        details = {h: r[i] for i, h in enumerate(head) if key(h) == "sport" and i < len(r) and r[i]}
        contacts = {}
        for i, h in enumerate(head):
            m = CONTACT.match(key(h))
            if m and i < len(r) and r[i]:
                who = "emergency" if m.group(1).startswith("emergency") else "parent" + (m.group(2) or m.group(3) or "1")
                contacts.setdefault(who, {})[CFIELD.get(m.group(4), m.group(4))] = r[i]
        bi = next((i for i, h in enumerate(head) if key(h) in ("birthdate", "dob", "dateofbirth", "birthday")), None)
        birth = norm_date(r[bi]) if bi is not None and bi < len(r) else None
        st = get(r, "status")
        vals.append("(" + ", ".join([q(sid), q(first), q(last), q(norm_grade(get(r, "grade"))), q(norm_gender(get(r, "gender"))),
            q(st or None), q(is_cleared(st)), q(norm_date(get(r, "cleared_on"))), q(norm_date(get(r, "expires_on"))),
            q(json.dumps(details)) + "::jsonb", q(birth), q(json.dumps(contacts)) + "::jsonb"]) + ")")
    print("Columns used:", {f: head[i] for f, i in col.items()})
    print("Rows:", len(vals))
    if dry: return
    sql = ("insert into public.clearances (student_id, first_name, last_name, grade, gender, status, cleared, cleared_on, expires_on, details, birthdate, contacts) values\n"
           + ",\n".join(vals) +
           "\non conflict (student_id) do update set first_name = excluded.first_name, last_name = excluded.last_name, grade = excluded.grade,"
           " gender = excluded.gender, status = excluded.status, cleared = excluded.cleared, cleared_on = excluded.cleared_on,"
           " expires_on = excluded.expires_on, details = excluded.details, birthdate = excluded.birthdate, contacts = excluded.contacts, imported_at = now();\n"
           "select json_build_object('rows', (select count(*) from public.clearances), 'with_contacts', (select count(*) from public.clearances where contacts <> '{}'), 'with_birthdate', (select count(*) from public.clearances where birthdate is not null), 'cleared', (select count(*) from public.clearances where cleared),"
           " 'on_team', (select count(*) from public.clearances where profile_id is not null)) as result;\n")
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as w:
        k = os.path.join(w, "k"); open(k, "wb").write(base64.b64encode(os.urandom(48)))
        s = os.path.join(w, "s.sql"); open(s, "w").write(sql)
        kb = subprocess.run(["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", pub, "-pkeyopt", "rsa_padding_mode:oaep",
                             "-pkeyopt", "rsa_oaep_md:sha256", "-in", k], capture_output=True, check=True).stdout
        sb = subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "200000", "-pass", "file:" + k, "-in", s],
                            capture_output=True, check=True).stdout
    open(os.path.join(out, "clearances.key.enc"), "w").write(base64.b64encode(kb).decode())
    open(os.path.join(out, "clearances.sql.enc"), "w").write(base64.b64encode(sb).decode())
    print("Wrote", out)

main()
