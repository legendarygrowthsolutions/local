"""
Pull Foursquare Open Source Places (Apache 2.0) for Nagpur and report what's in it.

One-time setup (the dataset is gated, auto-approved):
  1. Sign in at https://huggingface.co/datasets/foursquare/fsq-os-places and accept the terms.
  2. pip install duckdb huggingface_hub
  3. hf auth login            (stores your token in ~/.cache/huggingface; this script never prints it)

Run:
  python3 scripts/places/fsq_nagpur.py            # latest release
  python3 scripts/places/fsq_nagpur.py 2026-11-17 # a specific release

Writes data/places/nagpur-fsq.csv and prints a coverage summary.
"""

import os
import sys

import duckdb

RELEASE = sys.argv[1] if len(sys.argv) > 1 else "2026-11-17"
SRC = f"hf://datasets/foursquare/fsq-os-places/release/dt={RELEASE}"
# Nagpur metro, generous box (city + Hingna, Kamptee, Wadi, Butibori edges)
LAT = (20.95, 21.30)
LNG = (78.90, 79.25)
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "data", "places", "nagpur-fsq.csv")

con = duckdb.connect()
con.execute("INSTALL httpfs; LOAD httpfs;")
con.execute("CREATE SECRET hf (TYPE HUGGINGFACE, PROVIDER credential_chain);")

print(f"Reading {SRC} (filters on lat/lng, so only a slice of the ~11.6 GB is fetched)…")
con.execute(f"""
  CREATE TABLE nagpur AS
  SELECT fsq_place_id, name, latitude, longitude, address, locality, region, postcode,
         tel, website, email, instagram, facebook_id,
         fsq_category_labels, date_created, date_refreshed, date_closed, unresolved_flags
  FROM read_parquet('{SRC}/places/parquet/*.parquet')
  WHERE latitude BETWEEN {LAT[0]} AND {LAT[1]}
    AND longitude BETWEEN {LNG[0]} AND {LNG[1]}
""")

def q(sql):
    return con.execute(sql).fetchall()

total, open_ = q("SELECT count(*), count(*) FILTER (WHERE date_closed IS NULL) FROM nagpur")[0]
print(f"\nPlaces in box: {total:,}  (open: {open_:,}, marked closed: {total - open_:,})")

print("\nField fill rate (open places):")
for col in ["address", "locality", "postcode", "tel", "website", "email", "instagram", "fsq_category_labels"]:
    n = q(f"SELECT count(*) FROM nagpur WHERE date_closed IS NULL AND {col} IS NOT NULL AND CAST({col} AS VARCHAR) NOT IN ('', '[]')")[0][0]
    print(f"  {col:22s} {n:7,}  {100 * n / max(open_, 1):5.1f}%")

print("\nFreshness (date_refreshed, open places):")
for label, cond in [("refreshed since 2025", "date_refreshed >= '2025-01-01'"),
                    ("2023–2024", "date_refreshed >= '2023-01-01' AND date_refreshed < '2025-01-01'"),
                    ("older than 2023", "date_refreshed < '2023-01-01'")]:
    n = q(f"SELECT count(*) FROM nagpur WHERE date_closed IS NULL AND {cond}")[0][0]
    print(f"  {label:22s} {n:7,}")

print("\nFlagged as problematic (unresolved_flags non-empty):",
      q("SELECT count(*) FROM nagpur WHERE date_closed IS NULL AND len(unresolved_flags) > 0")[0][0])

print("\nTop categories (open places):")
for label, n in q("""
  SELECT split_part(lbl, ' > ', -1) AS cat, count(*) n
  FROM (SELECT unnest(fsq_category_labels) lbl FROM nagpur WHERE date_closed IS NULL)
  GROUP BY 1 ORDER BY 2 DESC LIMIT 40
"""):
    print(f"  {n:6,}  {label}")

print("\nCategories that matter for an events/things-to-do site:")
for kw in ["Café", "Coffee", "Restaurant", "Bar", "Brewery", "Pub", "Night", "Park", "Museum", "Theater",
           "Movie", "Gym", "Sports", "Stadium", "Turf", "Cricket", "Badminton", "Swimming", "Bowling",
           "Gaming", "Art", "Event", "Banquet", "Hotel", "Lake", "Temple", "Zoo", "Mall", "Club"]:
    n = q(f"SELECT count(*) FROM nagpur WHERE date_closed IS NULL AND array_to_string(fsq_category_labels, '|') ILIKE '%{kw}%'")[0][0]
    print(f"  {kw:12s} {n:6,}")

print("\nSample rows (random, open, with phone):")
for row in q("""
  SELECT name, array_to_string(fsq_category_labels, ', '), address, locality, tel, date_refreshed
  FROM nagpur WHERE date_closed IS NULL AND tel IS NOT NULL USING SAMPLE 15
"""):
    print("  ", " | ".join("" if v is None else str(v) for v in row))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
con.execute(f"COPY (SELECT * REPLACE (array_to_string(fsq_category_labels, ' ; ') AS fsq_category_labels, array_to_string(unresolved_flags, ',') AS unresolved_flags) FROM nagpur) TO '{os.path.abspath(OUT)}' (HEADER, DELIMITER ',')")
print(f"\nWrote {os.path.abspath(OUT)}")
