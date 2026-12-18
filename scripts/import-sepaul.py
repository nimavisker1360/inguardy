"""Import a bounded subset of Sepaul Research v1 (CC BY 4.0) through psql.
Use PGHOST/PGPORT/PGUSER/PGDATABASE and .pgpass. No user CSV input.
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import os
import pathlib
import subprocess
import zipfile

FILES = {
    "XAUUSD": ("ef24df726a5bf132f2e481bbb2b68a0a2fc446399a4129607ada50f1252dc2c8", "2026-06-01", "2026-10-01", ["M5", "M1"]),
    "BTCUSD": ("e1167c758844f86e9b99afa7858c72f9540e6e8535121cae80b6c2ab72d4dec1", "2026-07-20", "2026-09-26", ["M1"]),
}

def main():
    p = argparse.ArgumentParser()
    p.add_argument("symbol", choices=FILES)
    p.add_argument("archive", type=pathlib.Path)
    args = p.parse_args()
    digest, start, end, frames = FILES[args.symbol]
    if not os.getenv("PGDATABASE") or hashlib.sha256(args.archive.read_bytes()).hexdigest() != digest:
        raise SystemExit("Set PGDATABASE and supply the original verified 8a133f5 zip.")
    sql = io.StringIO()
    sql.write("""BEGIN;
CREATE TEMP TABLE seed (LIKE "ReplayReferenceCandle" INCLUDING INDEXES) ON COMMIT DROP;
COPY seed (dataset,symbol,timeframe,time,open,high,low,close,volume) FROM STDIN WITH CSV;
""")
    writer = csv.writer(sql, lineterminator="\n")
    with zipfile.ZipFile(args.archive) as feed:
        for frame in frames:
            prev = ""
            with feed.open(f"{args.symbol}_{frame}.csv".lower()) as stream:
                for row in csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig")):
                    stamp = row["time"]
                    if stamp < start or stamp >= end:
                        continue
                    t = dt.datetime.fromisoformat(stamp)
                    prices = [float(row[k]) for k in ("open","high","low","close")]
                    o,h,l,c = prices
                    if stamp <= prev or t.minute % int(frame[1:]) or t.second or not 0 < l <= min(o,c) <= max(o,c) <= h < 1e10 or int(row["tick_volume"]) < 0:
                        raise ValueError(stamp)
                    prev = stamp
                    writer.writerow([f"sepaul-{args.symbol.lower()}-8a133f5",args.symbol,frame,stamp,*prices,int(row["tick_volume"])])
    sql.write("""\\.
INSERT INTO "ReplayReferenceCandle" SELECT * FROM seed ON CONFLICT DO NOTHING;
SELECT symbol,timeframe,count(*),min(time),max(time) FROM seed GROUP BY symbol,timeframe;
COMMIT;
""")
    subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], input=sql.getvalue().encode("ascii"), check=True)

if __name__ == "__main__":
    main()
