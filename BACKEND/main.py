"""
ORION — backend
================
Petit serveur FastAPI qui :
  1. sert le frontend (dossier ../frontend) sur http://localhost:8000
  2. expose une API /api/... qui interroge les services externes
     (Open-Meteo, RainViewer) et met les réponses en cache.

Le navigateur ne parle donc qu'à ce serveur : les futures clés d'API
(aviation, sport, domotique…) resteront côté Python, jamais dans le JS.

Lancement (depuis le dossier ORION/) :
    pip install fastapi uvicorn httpx
    python backend/main.py
puis ouvrir http://localhost:8000
"""

from __future__ import annotations

import asyncio
import time
from pathlib import Path
from typing import Any

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

# --------------------------------------------------------------------------
# Configuration
# --------------------------------------------------------------------------
HOST = "0.0.0.0"          # "127.0.0.1" pour n'autoriser que ce PC
PORT = 8000
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

WEATHER_TTL = 10 * 60     # cache météo : 10 min
GEOCODE_TTL = 24 * 3600   # cache recherche de ville : 24 h
RADAR_TTL = 5 * 60        # cache radar : 5 min

OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_AIR = "https://air-quality-api.open-meteo.com/v1/air-quality"
OPEN_METEO_GEOCODE = "https://geocoding-api.open-meteo.com/v1/search"
RAINVIEWER = "https://api.rainviewer.com/public/weather-maps.json"

# --------------------------------------------------------------------------
# Application
# --------------------------------------------------------------------------
app = FastAPI(title="ORION API", version="1.0")

# Utile si tu ouvres le frontend avec un autre serveur (ex. Live Server)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)

client: httpx.AsyncClient | None = None


@app.on_event("startup")
async def _startup() -> None:
    global client
    client = httpx.AsyncClient(timeout=10, headers={"User-Agent": "ORION-dashboard/1.0"})


@app.on_event("shutdown")
async def _shutdown() -> None:
    if client:
        await client.aclose()


# --------------------------------------------------------------------------
# Cache mémoire très simple : {clé: (expiration, valeur)}
# --------------------------------------------------------------------------
_cache: dict[str, tuple[float, Any]] = {}


def cache_get(key: str) -> Any | None:
    item = _cache.get(key)
    if item and item[0] > time.time():
        return item[1]
    _cache.pop(key, None)
    return None


def cache_set(key: str, value: Any, ttl: int) -> None:
    _cache[key] = (time.time() + ttl, value)


async def get_json(url: str, params: dict | None = None) -> Any:
    assert client is not None
    try:
        r = await client.get(url, params=params)
        r.raise_for_status()
        return r.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Service externe indisponible : {exc}") from exc


# --------------------------------------------------------------------------
# API météo
# --------------------------------------------------------------------------
@app.get("/api/weather")
async def weather(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
):
    """Prévisions + qualité de l'air pour une position."""
    key = f"weather:{lat:.2f}:{lon:.2f}"
    if (cached := cache_get(key)) is not None:
        return cached

    forecast_params = {
        "latitude": lat,
        "longitude": lon,
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,"
                   "weather_code,wind_speed_10m,wind_direction_10m",
        "hourly": "temperature_2m,weather_code,is_day,precipitation_probability,uv_index",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,"
                 "uv_index_max,precipitation_probability_max",
        "timezone": "auto",
        "forecast_days": 10,
        "wind_speed_unit": "kmh",
    }
    air_params = {"latitude": lat, "longitude": lon, "current": "european_aqi", "timezone": "auto"}

    forecast, air = await asyncio.gather(
        get_json(OPEN_METEO_FORECAST, forecast_params),
        get_json(OPEN_METEO_AIR, air_params),
        return_exceptions=True,
    )
    if isinstance(forecast, Exception):
        raise forecast  # la météo est indispensable

    aqi = None
    if not isinstance(air, Exception):
        aqi = (air.get("current") or {}).get("european_aqi")

    result = {"forecast": forecast, "air": {"european_aqi": aqi}}
    cache_set(key, result, WEATHER_TTL)
    return result


@app.get("/api/geocode")
async def geocode(q: str = Query(..., min_length=2, max_length=100)):
    """Recherche d'une ville → nom, région, pays, coordonnées, fuseau horaire."""
    key = f"geo:{q.lower().strip()}"
    if (cached := cache_get(key)) is not None:
        return cached

    data = await get_json(OPEN_METEO_GEOCODE, {"name": q, "count": 1, "language": "fr", "format": "json"})
    results = data.get("results") or []
    if not results:
        raise HTTPException(status_code=404, detail="Ville introuvable")

    r = results[0]
    loc = {
        "name": r.get("name"),
        "region": r.get("admin1", ""),
        "country": r.get("country", ""),
        "latitude": r.get("latitude"),
        "longitude": r.get("longitude"),
        "timezone": r.get("timezone"),
    }
    cache_set(key, loc, GEOCODE_TTL)
    return loc


@app.get("/api/radar")
async def radar():
    """Dernière image radar RainViewer → modèle d'URL de tuiles prêt à l'emploi."""
    if (cached := cache_get("radar")) is not None:
        return cached

    data = await get_json(RAINVIEWER)
    frames = (data.get("radar") or {}).get("past") or []
    if not frames:
        raise HTTPException(status_code=404, detail="Pas d'image radar")

    last = frames[-1]
    result = {
        "time": last["time"],
        "tiles": f"{data['host']}{last['path']}/256/{{z}}/{{x}}/{{y}}/2/1_1.png",
    }
    cache_set("radar", result, RADAR_TTL)
    return result


@app.get("/api/health")
async def health():
    return {"status": "ok", "time": int(time.time())}


# --------------------------------------------------------------------------
# Frontend (à déclarer APRÈS les routes /api)
# --------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
async def root():
    return RedirectResponse("/pages/home.html")

from aviation import router as aviation_router
app.include_router(aviation_router)

app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


if __name__ == "__main__":
    uvicorn.run("main:app", host=HOST, port=PORT, reload=True, app_dir=str(Path(__file__).parent))
