"""
ORION — module Aviation (METAR / TAF)
=====================================
Source : aviationweather.gov (NOAA / NWS), API publique, sans clé.
Les messages bruts sont décodés ici (parseur maison) : le frontend reçoit
des données propres et ne dépend pas du format JSON amont.

Branchement dans main.py — à placer AVANT la ligne `app.mount(...)` :

    from aviation import router as aviation_router
    app.include_router(aviation_router)

Routes :
    GET /api/aviation/metar?ids=LFPO,LFPB,...   (cache 5 min)
    GET /api/aviation/taf?ids=LFPO,LFPB,...     (cache 20 min)
"""
from __future__ import annotations

import re
import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/aviation", tags=["aviation"])

AWC_BASE = "https://aviationweather.gov/api/data"
HEADERS = {"User-Agent": "ORION-dashboard/1.0 (usage personnel)"}
METAR_TTL = 5 * 60
TAF_TTL = 20 * 60
MAX_IDS = 12

_cache: dict[str, tuple[float, dict]] = {}


# ──────────────────────────────────────────────────────────────────────────
#  Utilitaires
# ──────────────────────────────────────────────────────────────────────────
def _parse_ids(ids: str) -> list[str]:
    out = []
    for raw in ids.upper().replace(" ", "").split(","):
        if re.fullmatch(r"[A-Z]{4}", raw) and raw not in out:
            out.append(raw)
    if not out:
        raise HTTPException(400, "Paramètre ids invalide (codes OACI à 4 lettres, séparés par des virgules).")
    return out[:MAX_IDS]


def _iso(dt: datetime | None) -> str | None:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if dt else None


def _resolve_day(day: int, hour: int, minute: int, ref: datetime) -> datetime:
    """Transforme un groupe JJHHMM (sans mois ni année) en date complète,
    en choisissant le mois (précédent / courant / suivant) le plus proche de `ref`."""
    extra = timedelta(0)
    if hour == 24:  # « 24 » = minuit en fin de journée
        hour, extra = 0, timedelta(days=1)
    best = None
    for shift in (-1, 0, 1):
        y, m = ref.year, ref.month + shift
        if m == 0:
            y, m = y - 1, 12
        elif m == 13:
            y, m = y + 1, 1
        try:
            cand = datetime(y, m, day, hour, minute, tzinfo=timezone.utc) + extra
        except ValueError:  # ex. 31 dans un mois de 30 jours
            continue
        if best is None or abs(cand - ref) < abs(best - ref):
            best = cand
    return best or ref


async def _fetch_awc(kind: str, ids: list[str], **params) -> list[dict]:
    async with httpx.AsyncClient(timeout=12, headers=HEADERS) as client:
        r = await client.get(f"{AWC_BASE}/{kind}", params={"ids": ",".join(ids), "format": "json", **params})
    if r.status_code == 204 or not r.content.strip():
        return []
    r.raise_for_status()
    data = r.json()
    return data if isinstance(data, list) else []


async def _cached(key: str, ttl: int, producer):
    now = time.time()
    hit = _cache.get(key)
    if hit and now - hit[0] < ttl:
        return hit[1]
    try:
        value = await producer()
    except (httpx.HTTPError, ValueError) as exc:
        if hit:  # on préfère une donnée un peu ancienne à une erreur
            return {**hit[1], "stale": True}
        raise HTTPException(502, f"aviationweather.gov indisponible : {exc}") from exc
    _cache[key] = (now, value)
    return value


# ──────────────────────────────────────────────────────────────────────────
#  Décodage METAR / TAF
# ──────────────────────────────────────────────────────────────────────────
WIND_RE = re.compile(r"^(\d{3}|VRB|///)(\d{2,3}|//)(?:G(\d{2,3}))?(KT|MPS)$")
VARDIR_RE = re.compile(r"^(\d{3})V(\d{3})$")
VIS_RE = re.compile(r"^(\d{4})(NDV)?$")
CLOUD_RE = re.compile(r"^(FEW|SCT|BKN|OVC)(\d{3}|///)(CB|TCU|///)?$")
VV_RE = re.compile(r"^VV(\d{3}|///)$")
TEMP_RE = re.compile(r"^(M?\d{2})/(M?\d{2})?$")
QNH_RE = re.compile(r"^Q(\d{4})$")
ALT_RE = re.compile(r"^A(\d{4})$")
WX_RE = re.compile(
    r"^(\+|-|VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?"
    r"((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)*)$"
)

WX_FR = {
    "DZ": "bruine", "RA": "pluie", "SN": "neige", "SG": "neige en grains", "IC": "cristaux de glace",
    "PL": "granules de glace", "GR": "grêle", "GS": "grésil", "UP": "précipitations",
    "BR": "brume", "FG": "brouillard", "FU": "fumée", "VA": "cendres", "DU": "poussière",
    "SA": "sable", "HZ": "brume sèche", "PO": "tourbillons", "SQ": "grains", "FC": "trombe",
    "SS": "tempête de sable", "DS": "tempête de poussière",
}
DESC_FR = {
    "MI": "mince", "PR": "partiel", "BC": "bancs de", "DR": "chasse-", "BL": "chasse haute",
    "SH": "averses de", "TS": "orage", "FZ": "se congelant",
}
COVER_FR = {"FEW": "peu", "SCT": "épars", "BKN": "fragmenté", "OVC": "couvert"}


def _temp(s: str | None) -> int | None:
    if not s:
        return None
    return -int(s[1:]) if s.startswith("M") else int(s)


def _decode_wx(tok: str) -> dict | None:
    if len(tok) < 2 or tok in ("NSW",):
        return None
    m = WX_RE.match(tok)
    if not m or not (m.group(2) or m.group(3)):
        return None
    intensity, desc, phen = m.group(1) or "", m.group(2) or "", m.group(3) or ""
    words = []
    if desc == "TS":
        words.append("orage")
        if phen:
            words.append("avec " + ", ".join(WX_FR[phen[i:i + 2]] for i in range(0, len(phen), 2)))
    else:
        if desc:
            words.append(DESC_FR[desc])
        words += [WX_FR[phen[i:i + 2]] for i in range(0, len(phen), 2)]
    text = " ".join(words)
    if intensity == "-":
        text += " faible"
    elif intensity == "+":
        text += " forte"
    elif intensity == "VC":
        text += " au voisinage"
    return {"code": tok, "text": text.strip()}


def flight_category(vis_m: int | None, ceiling_ft: int | None) -> str | None:
    """Catégorie de vol (code couleur usuel VFR / MVFR / IFR / LIFR), seuils arrondis en mètres."""
    if vis_m is None and ceiling_ft is None:
        return None
    v = vis_m if vis_m is not None else 99999
    c = ceiling_ft if ceiling_ft is not None else 99999
    if c < 500 or v < 1500:
        return "LIFR"
    if c < 1000 or v < 5000:
        return "IFR"
    if c <= 3000 or v < 8000:
        return "MVFR"
    return "VFR"


def _parse_conditions(tokens: list[str]) -> dict:
    """Décode une suite de groupes vent / visi / temps / nuages (commune au METAR et au TAF)."""
    cond: dict = {"wind": None, "vis_m": None, "cavok": False, "wx": [], "clouds": [],
                  "nsc": False, "nsw": False, "vv_ft": None}
    for tok in tokens:
        if m := WIND_RE.match(tok):
            d, s, g, unit = m.groups()
            k = 1.944 if unit == "MPS" else 1
            cond["wind"] = {
                "dir": None if d in ("VRB", "///") else int(d),
                "variable": d == "VRB",
                "speed": None if s == "//" else round(int(s) * k),
                "gust": round(int(g) * k) if g else None,
                "var_from": None, "var_to": None,
            }
        elif (m := VARDIR_RE.match(tok)) and cond["wind"]:
            cond["wind"]["var_from"], cond["wind"]["var_to"] = int(m.group(1)), int(m.group(2))
        elif tok == "CAVOK":
            cond.update(cavok=True, vis_m=10000)
        elif (m := VIS_RE.match(tok)) and cond["vis_m"] is None:
            v = int(m.group(1))
            cond["vis_m"] = 10000 if v == 9999 else v
        elif m := CLOUD_RE.match(tok):
            cover, base, typ = m.groups()
            cond["clouds"].append({
                "cover": cover, "cover_fr": COVER_FR[cover],
                "base_ft": None if base == "///" else int(base) * 100,
                "type": None if typ in (None, "///") else typ,
            })
        elif m := VV_RE.match(tok):
            cond["vv_ft"] = None if m.group(1) == "///" else int(m.group(1)) * 100
        elif tok in ("NSC", "NCD", "SKC", "CLR"):
            cond["nsc"] = True
        elif tok == "NSW":
            cond["nsw"] = True
        elif wx := _decode_wx(tok):
            cond["wx"].append(wx)
    return cond


def _ceiling(cond: dict) -> int | None:
    bases = [c["base_ft"] for c in cond["clouds"] if c["cover"] in ("BKN", "OVC") and c["base_ft"] is not None]
    if cond.get("vv_ft") is not None:
        bases.append(cond["vv_ft"])
    return min(bases) if bases else None


def _finish(cond: dict) -> dict:
    cond["ceiling_ft"] = _ceiling(cond)
    cond["category"] = flight_category(cond["vis_m"], cond["ceiling_ft"])
    return cond


def parse_metar(raw: str, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    toks = raw.replace("=", "").split()
    while toks and toks[0] in ("METAR", "SPECI", "COR"):
        toks.pop(0)
    out: dict = {"raw": raw.strip(), "station": toks[0] if toks else None, "obs_time": None,
                 "auto": False, "temp": None, "dewp": None, "qnh": None, "trend": None}
    body, trend = [], []
    in_trend = False
    for tok in toks[1:]:
        if tok in ("NOSIG", "BECMG", "TEMPO", "RMK"):
            in_trend = True
        if in_trend:
            trend.append(tok)
            continue
        if re.fullmatch(r"\d{6}Z", tok):
            out["obs_time"] = _iso(_resolve_day(int(tok[:2]), int(tok[2:4]), int(tok[4:6]), now))
        elif tok == "AUTO":
            out["auto"] = True
        elif m := TEMP_RE.match(tok):
            out["temp"], out["dewp"] = _temp(m.group(1)), _temp(m.group(2))
        elif m := QNH_RE.match(tok):
            out["qnh"] = int(m.group(1))
        elif m := ALT_RE.match(tok):
            out["qnh"] = round(int(m.group(1)) / 100 * 33.8639)
        elif tok.startswith("R") and "/" in tok:  # RVR / état de piste : ignorés
            continue
        else:
            body.append(tok)
    out.update(_finish(_parse_conditions(body)))
    out["trend"] = " ".join(trend) or None
    return out


CHANGE_RE = re.compile(r"^(BECMG|TEMPO|PROB30|PROB40|FM\d{6})$")
PERIOD_RE = re.compile(r"^(\d{2})(\d{2})/(\d{2})(\d{2})$")


def parse_taf(raw: str, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    toks = [t for t in raw.replace("=", "").split() if t]
    while toks and toks[0] in ("TAF", "AMD", "COR"):
        toks.pop(0)
    out: dict = {"raw": raw.strip(), "station": toks[0] if toks else None, "issued": None,
                 "valid_from": None, "valid_to": None, "base": None, "changes": []}
    i = 1
    issued = now
    if i < len(toks) and re.fullmatch(r"\d{6}Z", toks[i]):
        issued = _resolve_day(int(toks[i][:2]), int(toks[i][2:4]), int(toks[i][4:6]), now)
        out["issued"] = _iso(issued)
        i += 1
    if i < len(toks) and (m := PERIOD_RE.match(toks[i])):
        vf = _resolve_day(int(m.group(1)), int(m.group(2)), 0, issued)
        vt = _resolve_day(int(m.group(3)), int(m.group(4)), 0, vf + timedelta(hours=12))
        out["valid_from"], out["valid_to"] = _iso(vf), _iso(vt)
        i += 1
    ref = issued

    # Découpage en blocs : [type, prob, période, groupes]
    blocks: list[dict] = [{"type": "BASE", "prob": None, "from": out["valid_from"], "to": out["valid_to"], "toks": []}]
    while i < len(toks):
        tok = toks[i]
        if CHANGE_RE.match(tok):
            if tok.startswith("FM"):
                dt = _resolve_day(int(tok[2:4]), int(tok[4:6]), int(tok[6:8]), ref)
                blocks.append({"type": "FM", "prob": None, "from": _iso(dt), "to": None, "toks": []})
            else:
                prob = int(tok[4:]) if tok.startswith("PROB") else None
                kind = tok if not prob else "PROB"
                if prob and i + 1 < len(toks) and toks[i + 1] == "TEMPO":
                    kind, i = "TEMPO", i + 1
                blocks.append({"type": kind, "prob": prob, "from": None, "to": None, "toks": []})
                if i + 1 < len(toks) and (m := PERIOD_RE.match(toks[i + 1])):
                    f = _resolve_day(int(m.group(1)), int(m.group(2)), 0, ref)
                    t = _resolve_day(int(m.group(3)), int(m.group(4)), 0, f + timedelta(hours=6))
                    blocks[-1]["from"], blocks[-1]["to"] = _iso(f), _iso(t)
                    i += 1
        elif re.fullmatch(r"T[XN]M?\d{2}/\d{4}Z", tok):
            pass  # températures max/min : ignorées
        else:
            blocks[-1]["toks"].append(tok)
        i += 1

    # Les FM se terminent au début du FM suivant (ou en fin de validité)
    fms = [b for b in blocks if b["type"] == "FM"]
    for a, b in zip(fms, fms[1:] + [None]):
        a["to"] = b["from"] if b else out["valid_to"]

    for b in blocks:
        cond = _finish(_parse_conditions(b.pop("toks")))
        b.update(cond)
    out["base"] = blocks[0]
    out["changes"] = blocks[1:]
    return out


# ──────────────────────────────────────────────────────────────────────────
#  Routes
# ──────────────────────────────────────────────────────────────────────────
@router.get("/metar")
async def metar(ids: str = Query(..., description="Codes OACI séparés par des virgules")):
    icaos = _parse_ids(ids)

    async def produce():
        rows = await _fetch_awc("metar", icaos, hours=3)
        latest: dict[str, dict] = {}
        for r in rows:
            sid = (r.get("icaoId") or "").upper()
            t = r.get("obsTime") or 0
            if sid and (sid not in latest or t > (latest[sid].get("obsTime") or 0)):
                latest[sid] = r
        stations = []
        for sid in icaos:
            r = latest.get(sid)
            if not r or not r.get("rawOb"):
                stations.append({"station": sid, "available": False})
                continue
            d = parse_metar(r["rawOb"])
            if isinstance(r.get("obsTime"), (int, float)):
                d["obs_time"] = _iso(datetime.fromtimestamp(r["obsTime"], timezone.utc))
            d.update(available=True, station=sid, name=r.get("name"),
                     lat=r.get("lat"), lon=r.get("lon"), elev_m=r.get("elev"))
            stations.append(d)
        return {"fetched_at": _iso(datetime.now(timezone.utc)), "stations": stations}

    return await _cached("metar:" + ",".join(sorted(icaos)), METAR_TTL, produce)


@router.get("/taf")
async def taf(ids: str = Query(..., description="Codes OACI séparés par des virgules")):
    icaos = _parse_ids(ids)

    async def produce():
        rows = await _fetch_awc("taf", icaos)
        latest: dict[str, dict] = {}
        for r in rows:
            sid = (r.get("icaoId") or "").upper()
            if sid and sid not in latest:  # l'API renvoie le plus récent en premier
                latest[sid] = r
        tafs = []
        for sid in icaos:
            r = latest.get(sid)
            raw = r and (r.get("rawTAF") or r.get("rawOb"))
            if not raw:
                tafs.append({"station": sid, "available": False})
                continue
            d = parse_taf(raw)
            d.update(available=True, station=sid, name=r.get("name"))
            tafs.append(d)
        return {"fetched_at": _iso(datetime.now(timezone.utc)), "tafs": tafs}

    return await _cached("taf:" + ",".join(sorted(icaos)), TAF_TTL, produce)