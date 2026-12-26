#!/usr/bin/env python3
"""Build a static geographic Metro Madrid snapshot from the CRTM track segments.

python build_rail_geometry.py --output metro-geometry.mjs
--save-raw DIR retains the audited IDs and features for reproducible offline use.
--input-dir DIR rebuilds from that capture rather than accessing the network.
--check verifies a snapshot instead of writing it. No third-party dependencies.

The station/line board covers Metro L1–L12, Ramal and ML1–ML3, not Parla ML4.
Shapes are real operator segments, never interpolated between station locations.
"""
import argparse
import datetime as dt
import json
import math
import os
import re
import tempfile
import time
from collections import defaultdict
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = "https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/"
MODES = ("M4", "M10")
SOURCES = {mode: f"{BASE}{mode}_Red/FeatureServer/4" for mode in MODES}
FIELDS = "OBJECTID,NUMEROLINEAUSUARIO,CODIGOITINERARIO,SENTIDO,NUMEROORDEN,FECHAACTUAL"
ORDER = tuple([str(i) for i in range(1, 13)] + ["R", "ML1", "ML2", "ML3"])
# CRTM differentiates the two directions of ring lines and the change-of-train sections.
# Normalize for display only. Do not select only one itinerary/direction or connect sublines.
M4 = {str(i): str(i) for i in range(1, 13)}
M4.update({"r": "R", "6-1": "6", "6-2": "6", "7a": "7", "7b": "7",
           "9a": "9", "9b": "9", "10a": "10", "10b": "10",
           "12-1": "12", "12-2": "12"})
M10 = {"1": "ML1", "2": "ML2", "3": "ML3", "4-1": None, "4-2": None, "4": None}
TOLERANCE_M = 2.0  # geometric error before 5-decimal rounding (adds <0.72 m in Madrid)
BATCH = 200


def require(condition, msg):
    if not condition:
        raise ValueError(msg)


def query(mode, **parameters):
    url = SOURCES[mode] + "/query?" + urlencode(parameters)
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent": "Anden rail map snapshot"}), timeout=45) as response:
                payload = json.load(response)
            require(isinstance(payload, dict) and "error" not in payload, f"{mode}: ArcGIS error: {str(payload.get('error'))[:250]}")
            return payload
        except (URLError, TimeoutError) as err:
            if isinstance(err, HTTPError) and err.code not in (408, 429, 500, 502, 503, 504):
                raise
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def read_ids(mode):
    ids = query(mode, where="1=1", returnIdsOnly="true", f="json").get("objectIds")
    require(isinstance(ids, list) and 1 < len(ids) < 20000, f"{mode}: invalid object ID list")
    require(all(type(i) is int for i in ids) and len(ids) == len(set(ids)), f"{mode}: ambiguous object IDs")
    return sorted(ids)


def download(mode):
    ids = read_ids(mode)
    features = []
    # Current layers contain fewer than 800 features (server cap 1,000).
    # Get a single page in that case, still cross-checking it against the ID manifest.
    size = len(ids) if len(ids) <= 800 else BATCH
    for pos in range(0, len(ids), size):
        requested = ids[pos:pos+size]
        selector = {"where":"1=1"} if size == len(ids) else {"objectIds":",".join(map(str, requested))}
        page = query(mode, **selector, outFields=FIELDS,
                     returnGeometry="true", outSR=4326, f="geojson")
        require(page.get("type") == "FeatureCollection" and not page.get("exceededTransferLimit"), f"{mode}: invalid or truncated page")
        rows = page.get("features", [])
        got = [row["properties"]["OBJECTID"] for row in rows]
        require(sorted(got) == requested, f"{mode}: missing or duplicate feature in page {pos}")
        features.extend(rows)
    require(read_ids(mode) == ids, f"{mode}: source changed while downloading (retry later)")
    return {"objectIds": ids, "features": features}


def simplify(coords):
    """Ramer–Douglas–Peucker in local metric coordinates; fixed rounding for deterministic output."""
    points = []
    for pair in coords:
        require(isinstance(pair, list) and len(pair) >= 2, "invalid GeoJSON coordinate")
        lon, lat = pair[:2]
        require(all(type(c) in (int, float) and math.isfinite(c) for c in (lon, lat)),
                "non-finite GeoJSON coordinate")
        require(-4.65 <= lon <= -2.95 and 39.9 <= lat <= 41.18, f"not in Madrid: {(lon, lat)}")
        if not points or (lon, lat) != points[-1]:
            points.append((lon, lat))
    require(len(points) >= 2, "degenerate source path")
    lon0, lat0 = points[0]
    sx = 111319.491 * math.cos(math.radians(sum(lat for _, lat in points)/len(points)))
    xy = [((lon-lon0)*sx, (lat-lat0)*111319.491) for lon, lat in points]
    keep = {0, len(xy)-1}
    stack = [(0, len(xy)-1)]
    while stack:
        i, j = stack.pop()
        x0, y0 = xy[i]
        dx, dy = xy[j][0]-x0, xy[j][1]-y0
        length2 = dx*dx + dy*dy
        worst, index = TOLERANCE_M**2, None
        for k in range(i+1, j):
            xx, yy = xy[k][0]-x0, xy[k][1]-y0
            t = min(1., max(0., (xx*dx+yy*dy)/length2)) if length2 else 0.
            d2 = (xx-t*dx)**2 + (yy-t*dy)**2
            if d2 > worst:
                worst, index = d2, k
        if index is not None:
            keep.add(index)
            stack.extend(((i,index),(index,j)))
    result = []
    for k in sorted(keep):
        lon, lat = points[k]
        p = [round(lat, 5), round(lon, 5)]  # Leaflet order (NOT GeoJSON order)
        if not result or p != result[-1]:
            result.append(p)
    require(len(result) >= 2, "path vanished after rounding")
    return result


def build(captures):
    lines = defaultdict(list)
    dates = set()
    for mode in MODES:
        ids = captures[mode]["objectIds"]
        features = captures[mode]["features"]
        require(isinstance(ids, list) and len(ids) == len(set(ids)) and len(ids) > 1, f"{mode}: incomplete ID manifest")
        require(sorted(row["properties"]["OBJECTID"] for row in features) == sorted(ids), f"{mode}: capture missing or duplicated IDs")
        labels, source_dates, senses = set(), set(), defaultdict(set)
        curved = 0
        for feature in features:
            p = feature["properties"]
            label = str(p["NUMEROLINEAUSUARIO"]).strip().lower()
            labels.add(label)
            names = M4 if mode == "M4" else M10
            require(label in names, f"{mode}: unrecognized line {label!r}, review source changes")
            stamp = p["FECHAACTUAL"]
            require(isinstance(stamp, str) and re.fullmatch(r"[0-9]{8}", stamp) and dt.datetime.strptime(stamp, "%Y%m%d"), f"{mode}: invalid update date")
            source_dates.add(stamp)
            name = names[label]
            if name is None:
                continue  # Independent Parla tram (the Metro tab does not list it).
            sense = str(p["SENTIDO"]).strip()
            require(sense in ("1","2"), f"{mode}: unexpected direction for {label}")
            senses[label].add(sense)
            geometry = feature["geometry"]
            require(geometry["type"] in ("LineString","MultiLineString"), f"{mode}: expected a geographic line")
            parts = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
            require(bool(parts), f"{mode}: empty geometry")
            for partno, source in enumerate(parts):
                path = simplify(source)
                key = (label, sense, int(p["CODIGOITINERARIO"]), int(p["NUMEROORDEN"]), int(p["OBJECTID"]), partno)
                lines[name].append((key, path))
                curved += len(path) > 2
        require(len(source_dates) == 1, f"{mode}: source contains mixed update dates; retry after publication")
        require(curved > 10, f"{mode}: suspicious track geometry; only station chords?")
        if mode == "M4":
            # Never silently publish half a branch or one side of a circular route.
            for branches, plain in [(("6-1","6-2"),"6"),(("7a","7b"),"7"),(("9a","9b"),"9"),
                                    (("10a","10b"),"10"),(("12-1","12-2"),"12")]:
                require((plain in labels and not (set(branches) & labels)) or set(branches) <= labels,
                        f"missing {mode} subline(s): {branches}")
        for label, seen in senses.items():
            # CRTM labels the two circuits 6-1/6-2 and 12-1/12-2;
            # BOTH itinerary labels legitimately report SENTIDO=1.
            if mode == "M4" and label in {"6-1","6-2","12-1","12-2"}:
                continue  # pair completeness validated immediately above
            require(seen == {"1","2"}, f"{mode} {label}: only directions {sorted(seen)!r}")
        dates.update(source_dates)
    require(set(lines) == set(ORDER), "Metro snapshot incomplete: " + repr(set(ORDER) ^ set(lines)))
    return {
        "dates": sorted(dates),
        "lines": {name: [path for _, path in sorted(lines[name])] for name in ORDER},
        "source": {"name": "Consorcio Regional de Transportes de Madrid (CRTM)",
                   "attribution": "Powered by CRTM", "url": "https://www.crtm.es/",
                   "license": "https://www.crtm.es/licencia-de-uso/",
                   "layers": list(SOURCES.values()),
                   "processing": "Tramos CRTM, reprojected to WGS84 and generalized at 2 m; coordinate order [latitude, longitude].",
                   "extent": "Metro L1–L12, Ramal, ML1–ML3. Excludes independent Tranvía de Parla (ML4)."}
    }


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        tmp = Path(f.name)
    try:
        tmp.chmod(0o644)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("metro-geometry.mjs"))
    parser.add_argument("--save-raw", type=Path)
    parser.add_argument("--input-dir", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    captures = {}
    for mode in MODES:
        if args.input_dir:
            captures[mode] = json.loads((args.input_dir / (mode+".json")).read_bytes())
        else:
            captures[mode] = download(mode)
    obj = build(captures)  # No partial replacement if either dataset failed.
    if args.save_raw:
        for mode, capture in captures.items():
            atomic_write(args.save_raw / (mode+".json"), json.dumps(capture, separators=(",",":")).encode())
    data = ("// Generated from official CRTM route segments; do not edit by hand.\nexport default " +
            json.dumps(obj, ensure_ascii=False, separators=(",",":")) + ";\n").encode()
    if args.check:
        require(args.output.read_bytes() == data, "saved snapshot differs from source")
    else:
        atomic_write(args.output, data)
    print(f"{','.join(obj['dates'])}: {len(obj['lines'])} lines, {sum(map(len,obj['lines'].values()))} paths, "
          f"{sum(len(p) for paths in obj['lines'].values() for p in paths)} points, {len(data)} bytes")


if __name__ == "__main__":
    main()
