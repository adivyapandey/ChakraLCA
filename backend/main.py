from typing import Literal, Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from pathlib import Path

from fastapi.staticfiles import StaticFiles

from backend.lca_engine import (
    BATTERY_EF,
    CREDIT_FACTORS,
    VEHICLE_SPECS,
    calculate_ev_lca,
    load_data,
)


app = FastAPI(title="CHAKRA LCA API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MASTER_DATA = load_data()


class LCARequest(BaseModel):
    state: str = Field(..., example="Uttar Pradesh")
    discom_code: Optional[str] = Field(None, example="PaVVNL")
    loss_mode: Literal["physical", "atc"] = "physical"
    vehicle_type: Literal["2W", "3W", "4W_SEDAN", "4W_SUV"] = "4W_SEDAN"
    battery_kwh: float = Field(30.0, gt=0, le=200)
    chemistry: Literal["LFP", "NMC"] = "LFP"
    second_life: bool = True
    recycling: bool = True
    # Optional advanced controls (defaults reproduce the base model exactly)
    ambient_temp_c: Optional[float] = Field(None, ge=-10, le=60)
    congestion: float = Field(1.0, ge=1.0, le=2.0)
    lifetime_km: Optional[float] = Field(None, gt=0, le=1_000_000)
    grid_scale: float = Field(1.0, gt=0, le=2.0)
    loss_reduction_pct: float = Field(0.0, ge=0, le=100)


@app.get("/api/locations")
def locations():
    return {
        "project": MASTER_DATA.get("project", "CHAKRA LCA"),
        "national_grid_ef_g_kwh": MASTER_DATA.get("national_grid_ef_g_kwh"),
        "national_physical_loss_pct": MASTER_DATA.get("national_physical_loss_pct"),
        "national_atc_loss_pct": MASTER_DATA.get("national_atc_loss_pct"),
        "grid_vintage": MASTER_DATA.get("grid_vintage"),
        "utility_vintage": MASTER_DATA.get("utility_vintage"),
        "states": MASTER_DATA.get("states", []),
        # model constants, so the frontend never has to hard-code them
        "vehicle_specs": VEHICLE_SPECS,
        "battery_ef_kg_kwh": BATTERY_EF,
        "credit_factors": CREDIT_FACTORS,
    }


@app.post("/api/calculate")
def calculate(req: LCARequest):
    output = calculate_ev_lca(
        data=MASTER_DATA,
        state_name=req.state,
        discom_code=req.discom_code,
        loss_mode=req.loss_mode,
        vehicle_type=req.vehicle_type,
        battery_kwh=req.battery_kwh,
        chemistry=req.chemistry,
        second_life=req.second_life,
        recycling=req.recycling,
        ambient_temp_c=req.ambient_temp_c,
        congestion=req.congestion,
        lifetime_km=req.lifetime_km,
        grid_scale=req.grid_scale,
        loss_reduction_pct=req.loss_reduction_pct,
    )
    if not output:
        raise HTTPException(status_code=404, detail="State not found")
    return output

# Optional: serve the frontend from the same origin (http://127.0.0.1:8000/).
# Mounted last so it never shadows the /api routes.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
