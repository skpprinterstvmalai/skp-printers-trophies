#!/usr/bin/env python3
"""
Polite local image downloader for SKP Printers & Trophies (skptrophies.in).
Run this on your own PC to cache all 139 exact real product images locally
into app/assets/skp/ and server/public/skp/ so the app loads 100% offline.
"""
import json, os, re, time, urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
CATALOG = os.path.join(ROOT, "server", "data", "skptrophies_catalog.json")
OUT_APP = os.path.join(ROOT, "app", "assets", "skp")
OUT_SRV = os.path.join(ROOT, "server", "public", "skp")
os.makedirs(OUT_APP, exist_ok=True)
os.makedirs(OUT_SRV, exist_ok=True)

with open(CATALOG, "r", encoding="utf-8") as f:
    items = json.load(f)

ok = 0
for i, row in enumerate(items, 1):
    sku, mrp, price, size, qty, cat, thumb_url, prod_url = row
    fname = re.sub(r"[^a-zA-Z0-9._-]", "_", sku).lower() + ".webp"
    p_app = os.path.join(OUT_APP, fname)
    p_srv = os.path.join(OUT_SRV, fname)
    if os.path.exists(p_app) and os.path.getsize(p_app) > 500:
        ok += 1
        continue
    try:
        req = urllib.request.Request(thumb_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
        with open(p_app, "wb") as f1:
            f1.write(data)
        with open(p_srv, "wb") as f2:
            f2.write(data)
        ok += 1
        print(f"[{i}/{len(items)}] OK {sku} ({len(data)} bytes)")
        time.sleep(0.15)
    except Exception as e:
        print(f"[{i}/{len(items)}] SKIP {sku}: {e}")

print(f"Done: {ok}/{len(items)} images cached locally.")
