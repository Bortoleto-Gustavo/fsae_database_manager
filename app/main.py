"""
FSAE DB Manager - backend.

Ferramenta administrativa para explorar um banco PostgreSQL via navegador:
DDL, DML, DQL, DTL e DCL, carga em bulk (CSV/JSON) e exportação.

Cada "conexão" do frontend (A/B) mantém uma conexão PostgreSQL persistente no
servidor, em modo autocommit. Assim BEGIN / SAVEPOINT / COMMIT / ROLLBACK
digitados (ou clicados) pelo usuário funcionam de verdade entre as requisições.
"""
import csv
import io
import json
import os
import re
import threading
import time

import psycopg2
from flask import Flask, Response, jsonify, request, send_from_directory
from psycopg2 import sql

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.getenv("DB_DIR", os.path.join(BASE_DIR, "..", "db"))
DSN = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/equipe_fsae")
MAX_ROWS = int(os.getenv("MAX_ROWS", "2000"))

app = Flask(__name__, static_folder=os.path.join(BASE_DIR, "static"), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # uploads de até 200 MB

SESSIONS = {}
SESSIONS_LOCK = threading.Lock()
TX_NAMES = {0: "idle", 1: "active", 2: "in_transaction", 3: "failed", 4: "unknown"}


# ----------------------------------------------------------------- utilidades
def jr(obj, status=200):
    """JSON que aceita Decimal, datas, etc. (tudo vira string)."""
    return Response(json.dumps(obj, default=str), status=status, mimetype="application/json")


def err(msg, status=400):
    return jr({"ok": False, "error": str(msg)}, status)


def new_conn():
    conn = psycopg2.connect(DSN)
    conn.autocommit = True
    return conn


def get_session():
    sid = request.headers.get("X-Session", "default")
    with SESSIONS_LOCK:
        s = SESSIONS.get(sid)
        if s is None or s["conn"].closed:
            conn = new_conn()
            with conn.cursor() as c:
                c.execute("SET statement_timeout = '60s'")
                c.execute("SET lock_timeout = '15s'")
                c.execute("SET application_name = 'fsae-manager'")
            s = {"conn": conn, "lock": threading.RLock()}
            SESSIONS[sid] = s
    return s


def session_state(conn):
    ts = conn.info.transaction_status
    st = {"tx": TX_NAMES.get(ts, "unknown"), "user": None, "isolation": None}
    if ts in (0, 2):
        with conn.cursor() as c:
            c.execute("SELECT current_user, current_setting('transaction_isolation')")
            st["user"], st["isolation"] = c.fetchone()
    return st


def admin_query(query, params=None):
    """Consulta de metadados em conexão curta, independente das sessões."""
    conn = new_conn()
    try:
        with conn.cursor() as c:
            c.execute(query, params)
            cols = [d.name for d in c.description]
            return cols, c.fetchall()
    finally:
        conn.close()


def _skip_quoted(s, i, q):
    j, n = i + 1, len(s)
    while j < n:
        if s[j] == q:
            if j + 1 < n and s[j + 1] == q:
                j += 2
                continue
            return j + 1
        j += 1
    return n


def split_sql(text):
    """Divide um script em comandos respeitando aspas, comentários e $$...$$."""
    stmts, start, i, n = [], 0, 0, len(text)
    while i < n:
        c = text[i]
        if c in ("'", '"'):
            i = _skip_quoted(text, i, c)
        elif text.startswith("--", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
        elif text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
        elif c == "$":
            m = re.match(r"\$[A-Za-z_0-9]*\$", text[i:])
            if m:
                tag = m.group(0)
                j = text.find(tag, i + len(tag))
                i = n if j < 0 else j + len(tag)
            else:
                i += 1
        elif c == ";":
            stmts.append(text[start:i])
            i += 1
            start = i
        else:
            i += 1
    stmts.append(text[start:])
    out = []
    for s in stmts:
        no_comments = re.sub(r"--[^\n]*|/\*.*?\*/", "", s, flags=re.S).strip()
        if no_comments:
            out.append(s.strip())
    return out


def run_statement(cur, stmt):
    t0 = time.time()
    try:
        cur.execute(stmt)
        ms = round((time.time() - t0) * 1000, 1)
        if cur.description:
            cols = [d.name for d in cur.description]
            rows = cur.fetchmany(MAX_ROWS + 1)
            truncated = len(rows) > MAX_ROWS
            return {
                "ok": True, "sql": stmt, "columns": cols,
                "rows": [list(r) for r in rows[:MAX_ROWS]],
                "rowcount": cur.rowcount, "status": cur.statusmessage,
                "truncated": truncated, "ms": ms,
            }
        return {"ok": True, "sql": stmt, "columns": [], "rows": [], "rowcount": cur.rowcount,
                "status": cur.statusmessage, "ms": ms}
    except Exception as e:  # noqa: BLE001 - devolvemos a mensagem do PostgreSQL ao usuário
        return {"ok": False, "sql": stmt, "error": str(e).strip(), "code": getattr(e, "pgcode", None),
                "ms": round((time.time() - t0) * 1000, 1)}


def run_script(conn, text):
    results = []
    with conn.cursor() as cur:
        for stmt in split_sql(text):
            r = run_statement(cur, stmt)
            results.append(r)
            if not r["ok"]:
                break
    return results


# --------------------------------------------------------------------- estáticos
@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


# --------------------------------------------------------------------- SQL livre
@app.post("/api/sql")
def api_sql():
    body = request.get_json(force=True)
    text = (body.get("sql") or "").strip()
    if not text:
        return err("Digite um comando SQL.")
    s = get_session()
    with s["lock"]:
        results = run_script(s["conn"], text)
        return jr({"ok": True, "results": results, "state": session_state(s["conn"])})


@app.get("/api/state")
def api_state():
    s = get_session()
    with s["lock"]:
        return jr(session_state(s["conn"]))


@app.post("/api/session/reset")
def api_session_reset():
    sid = request.headers.get("X-Session", "default")
    with SESSIONS_LOCK:
        s = SESSIONS.pop(sid, None)
    if s:
        try:
            s["conn"].close()  # o PostgreSQL faz ROLLBACK de transações abertas
        except Exception:  # noqa: BLE001
            pass
    s = get_session()
    return jr({"ok": True, "state": session_state(s["conn"])})


# --------------------------------------------------------------------- metadados
@app.get("/api/schema")
def api_schema():
    _, cols = admin_query("""
        SELECT c.relname, c.relkind::text, a.attname, format_type(a.atttypid, a.atttypmod),
               a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attidentity::text
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p')
        ORDER BY c.relname, a.attnum""")
    _, pks = admin_query("""
        SELECT c.relname, a.attname
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
        WHERE i.indisprimary AND n.nspname = 'public'
        ORDER BY c.relname, array_position(i.indkey::int2[], a.attnum)""")
    _, cons = admin_query("""
        SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid), contype::text
        FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype IN ('f', 'u', 'c')
        ORDER BY 1, 2""")
    _, idx = admin_query(
        "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2")

    tables, pkmap = {}, {}
    for t, col in pks:
        pkmap.setdefault(t, []).append(col)
    for rel, kind, col, typ, notnull, default, ident in cols:
        t = tables.setdefault(rel, {"name": rel, "kind": {"r": "table", "p": "table", "v": "view",
                                                         "m": "matview"}[kind],
                                   "columns": [], "pk": pkmap.get(rel, []),
                                   "constraints": [], "indexes": [], "rows": None})
        t["columns"].append({"name": col, "type": typ, "notnull": notnull, "default": default,
                             "identity": ident})  # 'a' = ALWAYS, 'd' = BY DEFAULT, '' = não
    for rel, name, definition, ctype in cons:
        rel = rel.strip('"')
        if rel.startswith("public."):
            rel = rel[7:]
        if rel in tables:
            tables[rel]["constraints"].append({"name": name, "def": definition, "type": ctype})
    for rel, name, definition in idx:
        if rel in tables:
            tables[rel]["indexes"].append({"name": name, "def": definition})
    conn = new_conn()
    try:
        with conn.cursor() as c:
            for t in tables.values():
                try:
                    c.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier("public", t["name"])))
                    t["rows"] = c.fetchone()[0]
                except Exception:  # noqa: BLE001
                    t["rows"] = None
    finally:
        conn.close()
    return jr({"ok": True, "tables": list(tables.values())})


@app.get("/api/roles")
def api_roles():
    cols, rows = admin_query("""
        SELECT r.rolname, r.rolsuper, r.rolcanlogin, r.rolcreatedb, r.rolcreaterole, r.rolinherit,
               r.rolconnlimit,
               ARRAY(SELECT b.rolname FROM pg_auth_members m JOIN pg_roles b ON b.oid = m.roleid
                     WHERE m.member = r.oid) AS member_of
        FROM pg_roles r WHERE r.rolname !~ '^pg_' ORDER BY 1""")
    return jr({"ok": True, "columns": cols, "rows": [list(r) for r in rows]})


@app.get("/api/privileges")
def api_privileges():
    role = request.args.get("role", "")
    privs = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
    cols = ", ".join("has_table_privilege(%s, c.oid, '{}')".format(p) for p in privs)
    try:
        _, rows = admin_query(
            "SELECT c.relname, {} FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m','p') ORDER BY 1".format(cols),
            [role] * len(privs))
    except Exception as e:  # noqa: BLE001
        return err(e)
    return jr({"ok": True, "privileges": privs, "rows": [list(r) for r in rows]})


# --------------------------------------------------------------------- CRUD (DML)
def _ident(name):
    return sql.Identifier("public", name)


@app.get("/api/table/<name>")
def table_rows(name):
    try:
        limit = max(1, min(int(request.args.get("limit", 50)), 1000))
        offset = max(0, int(request.args.get("offset", 0)))
    except ValueError:
        return err("limit/offset inválidos")
    where = request.args.get("where", "").strip()
    order = request.args.get("order", "").strip()
    direction = "DESC" if request.args.get("dir", "asc").lower() == "desc" else "ASC"
    base = sql.SQL("FROM {}").format(_ident(name))
    if where:
        base = base + sql.SQL(" WHERE ") + sql.SQL(where)  # filtro livre: ferramenta administrativa
    q = sql.SQL("SELECT * ") + base
    if order:
        q = q + sql.SQL(" ORDER BY {} {}").format(sql.Identifier(order), sql.SQL(direction))
    q = q + sql.SQL(" LIMIT {} OFFSET {}").format(sql.Literal(limit), sql.Literal(offset))
    s = get_session()
    with s["lock"]:
        conn = s["conn"]
        try:
            with conn.cursor() as c:
                c.execute(sql.SQL("SELECT count(*) ") + base)
                total = c.fetchone()[0]
                c.execute(q)
                cols = [d.name for d in c.description]
                rows = [list(r) for r in c.fetchall()]
        except Exception as e:  # noqa: BLE001
            return jr({"ok": False, "error": str(e).strip(), "state": session_state(conn)})
        return jr({"ok": True, "columns": cols, "rows": rows, "total": total,
                   "state": session_state(conn)})


def _exec_one(query, params=None):
    s = get_session()
    with s["lock"]:
        conn = s["conn"]
        with conn.cursor() as c:
            t0 = time.time()
            try:
                c.execute(query, params)
                out = {"ok": True, "status": c.statusmessage, "rowcount": c.rowcount,
                       "ms": round((time.time() - t0) * 1000, 1)}
                if c.description:
                    out["columns"] = [d.name for d in c.description]
                    out["rows"] = [list(r) for r in c.fetchall()]
                out["sql"] = c.query.decode() if c.query else ""
            except Exception as e:  # noqa: BLE001
                out = {"ok": False, "error": str(e).strip()}
        out["state"] = session_state(conn)
        return out


@app.post("/api/table/<name>/insert")
def table_insert(name):
    values = {k: v for k, v in (request.get_json(force=True).get("values") or {}).items()
              if v is not None and v != ""}
    if values:
        q = sql.SQL("INSERT INTO {} ({}) VALUES ({}) RETURNING *").format(
            _ident(name), sql.SQL(", ").join(map(sql.Identifier, values)),
            sql.SQL(", ").join(sql.Placeholder() * len(values)))
        return jr(_exec_one(q, list(values.values())))
    return jr(_exec_one(sql.SQL("INSERT INTO {} DEFAULT VALUES RETURNING *").format(_ident(name))))


@app.post("/api/table/<name>/update")
def table_update(name):
    body = request.get_json(force=True)
    pk, values = body.get("pk") or {}, body.get("values") or {}
    if not pk:
        return err("Tabela sem chave primária: use o console SQL para atualizar.")
    if not values:
        return err("Nada para atualizar.")
    q = sql.SQL("UPDATE {} SET {} WHERE {} RETURNING *").format(
        _ident(name),
        sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in values),
        sql.SQL(" AND ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in pk))
    return jr(_exec_one(q, [(None if v == "" else v) for v in values.values()] + list(pk.values())))


@app.post("/api/table/<name>/delete")
def table_delete(name):
    pk = request.get_json(force=True).get("pk") or {}
    if not pk:
        return err("Tabela sem chave primária: use o console SQL para excluir.")
    q = sql.SQL("DELETE FROM {} WHERE {}").format(
        _ident(name), sql.SQL(" AND ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in pk))
    return jr(_exec_one(q, list(pk.values())))


# --------------------------------------------------------------------- bulk / export
def _loadable_columns(name):
    _, rows = admin_query("""
        SELECT a.attname, a.attidentity::text FROM pg_attribute a
        WHERE a.attrelid = %s::regclass AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum""", ["public." + '"' + name.replace('"', '""') + '"'])
    return rows


@app.get("/api/template/<name>")
def bulk_template(name):
    try:
        cols = [c for c, ident in _loadable_columns(name) if ident != "a"]
    except Exception as e:  # noqa: BLE001
        return err(e)
    return Response(",".join(cols) + "\n", mimetype="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="{}_modelo.csv"'.format(name)})


@app.get("/api/export/<name>")
def export_table(name):
    s = get_session()
    with s["lock"]:
        buf = io.StringIO()
        try:
            with s["conn"].cursor() as c:
                c.copy_expert(sql.SQL("COPY (SELECT * FROM {}) TO STDOUT WITH (FORMAT csv, HEADER true)")
                              .format(_ident(name)).as_string(s["conn"]), buf)
        except Exception as e:  # noqa: BLE001
            return err(e)
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="{}.csv"'.format(name)})


def _json_to_csv(text):
    data = json.loads(text)
    if isinstance(data, dict):
        data = [data]
    if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
        raise ValueError("O JSON deve ser uma lista de objetos (um por linha).")
    cols = list(dict.fromkeys(k for r in data for k in r))
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(cols)
    for r in data:
        w.writerow(["" if r.get(c) is None else (json.dumps(r[c]) if isinstance(r[c], (dict, list))
                                                  else str(r[c]).lower() if isinstance(r[c], bool) else r[c])
                    for c in cols])
    return out.getvalue()


@app.post("/api/bulk/<name>")
def bulk_load(name):
    """Carga em massa: arquivo/texto CSV ou JSON -> tabela temporária -> INSERT ... SELECT."""
    if "file" in request.files and request.files["file"].filename:
        f = request.files["file"]
        text = f.read().decode("utf-8-sig")
        is_json = f.filename.lower().endswith(".json")
    else:
        text = (request.form.get("text") or "").lstrip("\ufeff")
        is_json = request.form.get("format") == "json"
    if not text.strip():
        return err("Envie um arquivo ou cole o conteúdo.")
    delim = request.form.get("delimiter", ",")
    delim = "\t" if delim in ("\\t", "tab") else delim
    header = request.form.get("header", "true") == "true"
    skip_conflicts = request.form.get("skip_conflicts") == "true"
    override = request.form.get("override_ids") == "true"
    try:
        if is_json:
            text, delim, header = _json_to_csv(text), ",", True
        if header:
            cols = next(csv.reader(io.StringIO(text), delimiter=delim))
            cols = [c.strip() for c in cols]
        else:
            cols = [c.strip() for c in request.form.get("columns", "").split(",") if c.strip()]
            if not cols:
                cols = [c for c, ident in _loadable_columns(name) if ident != "a"]
    except Exception as e:  # noqa: BLE001
        return err(e)

    s = get_session()
    with s["lock"]:
        conn = s["conn"]
        own_tx = conn.info.transaction_status == 0
        if conn.info.transaction_status == 3:
            return err("A conexão está em transação abortada: execute ROLLBACK antes.")
        ident_cols = sql.SQL(", ").join(map(sql.Identifier, cols))
        t0 = time.time()
        with conn.cursor() as c:
            try:
                c.execute("BEGIN" if own_tx else "SAVEPOINT _bulk_sp")
                c.execute(sql.SQL("CREATE TEMP TABLE _bulk_stage AS SELECT {} FROM {} WITH NO DATA")
                          .format(ident_cols, _ident(name)))
                copy_sql = sql.SQL("COPY _bulk_stage ({}) FROM STDIN WITH (FORMAT csv, HEADER {}, DELIMITER {})") \
                    .format(ident_cols, sql.SQL("true" if header else "false"), sql.Literal(delim)) \
                    .as_string(conn)
                c.copy_expert(copy_sql, io.StringIO(text))
                c.execute("SELECT count(*) FROM _bulk_stage")
                read = c.fetchone()[0]
                ins = sql.SQL("INSERT INTO {} ({}) {} SELECT {} FROM _bulk_stage {}").format(
                    _ident(name), ident_cols,
                    sql.SQL("OVERRIDING SYSTEM VALUE" if override else ""), ident_cols,
                    sql.SQL("ON CONFLICT DO NOTHING" if skip_conflicts else ""))
                c.execute(ins)
                inserted = c.rowcount
                c.execute("DROP TABLE _bulk_stage")
                if override:  # mantém a sequência da coluna identity alinhada com os ids carregados
                    c.execute("""SELECT a.attname FROM pg_attribute a
                                 WHERE a.attrelid = %s::regclass AND a.attidentity <> '' AND NOT a.attisdropped""",
                              ['public."{}"'.format(name.replace('"', '""'))])
                    for (col,) in c.fetchall():
                        if col in cols:
                            c.execute(sql.SQL(
                                "SELECT setval(pg_get_serial_sequence({}, {}), "
                                "COALESCE((SELECT max({}) FROM {}), 1))").format(
                                sql.Literal('public."{}"'.format(name.replace('"', '""'))),
                                sql.Literal(col), sql.Identifier(col), _ident(name)))
                c.execute("COMMIT" if own_tx else "RELEASE SAVEPOINT _bulk_sp")
            except Exception as e:  # noqa: BLE001
                try:
                    c.execute("ROLLBACK" if own_tx else "ROLLBACK TO SAVEPOINT _bulk_sp")
                    if not own_tx:
                        c.execute("RELEASE SAVEPOINT _bulk_sp")
                except Exception:  # noqa: BLE001
                    pass
                return jr({"ok": False, "error": str(e).strip(), "state": session_state(conn)})
        return jr({"ok": True, "read": read, "inserted": inserted, "skipped": read - inserted,
                   "committed": own_tx, "columns": cols, "ms": round((time.time() - t0) * 1000, 1),
                   "state": session_state(conn)})


# --------------------------------------------------------------------- reset
def _run_file(conn, filename):
    path = os.path.join(DB_DIR, filename)
    with open(path, encoding="utf-8") as fh:
        results = run_script(conn, fh.read())
    bad = [r for r in results if not r["ok"]]
    if bad:
        raise RuntimeError("{}: {}".format(filename, bad[0]["error"]))


def init_db(seed=True, drop=False):
    conn = new_conn()
    try:
        with conn.cursor() as c:
            if drop:
                c.execute("DROP SCHEMA public CASCADE")
                c.execute("CREATE SCHEMA public")
                c.execute("GRANT ALL ON SCHEMA public TO public")
        _run_file(conn, "schema.sql")
        if seed:
            _run_file(conn, "seed.sql")
    finally:
        conn.close()


@app.post("/api/reset")
def api_reset():
    seed = bool((request.get_json(silent=True) or {}).get("seed", True))
    with SESSIONS_LOCK:
        for s in SESSIONS.values():
            try:
                s["conn"].close()
            except Exception:  # noqa: BLE001
                pass
        SESSIONS.clear()
    try:
        init_db(seed=seed, drop=True)
    except Exception as e:  # noqa: BLE001
        return err(e, 500)
    return jr({"ok": True})


def bootstrap(retries=40):
    for attempt in range(retries):
        try:
            _, rows = admin_query("SELECT to_regclass('public.pessoa')")
            if rows[0][0] is None:
                print("[init] banco vazio: criando tabelas e dados de exemplo...")
                init_db(seed=True)
            return
        except psycopg2.OperationalError as e:
            print("[init] aguardando o PostgreSQL ({}/{}): {}".format(attempt + 1, retries, str(e).strip()))
            time.sleep(2)
    print("[init] não foi possível conectar ao PostgreSQL; verifique DATABASE_URL.")


bootstrap()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")), threaded=True)
