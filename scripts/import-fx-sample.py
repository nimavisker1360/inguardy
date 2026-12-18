"""Test-only, bounded CC BY 4.0 FX sample, revision 4e69488. Requires duckdb and psql."""
import csv
import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import duckdb

if os.getenv("PGHOST") not in ("localhost", "127.0.0.1") or "_test_" not in os.getenv("PGDATABASE", ""):
    raise SystemExit("Isolated local test database required")
duckdb.sql("SET timezone='UTC'")
for s, start, end, digest in [
    ("EURUSD","2025-05-20","2025-09-01","a3442664ff75272be823c7c240e49fb71b78b98143efad9bca7ed808aad221d9"),
    ("GBPUSD","2026-04-18","2026-05-28","97b44aa041d1cea91cbb4006c4f2f867652fb9a0341a9568b6227e80fa3adbc3")
]:
    file = Path(sys.argv[1]) / (s + ".parquet")
    if hashlib.sha256(file.read_bytes()).hexdigest() != digest:
        raise ValueError(s)
    src = duckdb.read_parquet(str(file))
    rows = duckdb.sql(f"""SELECT Time::timestamp t, Open, High, Low, Close, Volume FROM src
        WHERE Time::timestamp >= '{start}' AND Time::timestamp < '{end}' ORDER BY t""").fetchall()
    buf = io.StringIO()
    buf.write("""BEGIN;
CREATE TEMP TABLE sample (LIKE "ReplayReferenceCandle" INCLUDING INDEXES) ON COMMIT DROP;
COPY sample FROM STDIN WITH CSV;
""")
    writer = csv.writer(buf, lineterminator="\n")
    for t,o,h,l,c,v in rows:
        if t.minute%5 or t.second or not 0 < l <= min(o,c) <= max(o,c) <= h < 10 or v < 0:
            raise ValueError(t)
        writer.writerow(["yllvar-4e69488",s,"M5",t,o,h,l,c,v])
    buf.write("""\\.
INSERT INTO "ReplayReferenceCandle" SELECT * FROM sample ON CONFLICT DO NOTHING;
COMMIT;
""")
    subprocess.run(["psql","-X","-v","ON_ERROR_STOP=1"],input=buf.getvalue().encode(),check=True)
