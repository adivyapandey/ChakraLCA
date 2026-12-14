import json
from pathlib import Path


DATA_FILE = Path(__file__).resolve().parent.parent / "database" / "ChakraMasterData.json"

VEHICLE_SPECS = {
    "2W": {"ev_wh_km": 32.0, "ice_g_km": 46.0, "km": 90000.0},
    "3W": {"ev_wh_km": 85.0, "ice_g_km": 92.0, "km": 120000.0},
    "4W_SEDAN": {"ev_wh_km": 145.0, "ice_g_km": 180.0, "km": 150000.0},
    "4W_SUV": {"ev_wh_km": 185.0, "ice_g_km": 225.0, "km": 150000.0},
}

BATTERY_EF = {
    "LFP": 53.5,
    "NMC": 68.0,
}

# Circularity credits applied multiplicatively to the battery manufacturing burden.
CREDIT_FACTORS = {"second_life": 0.78, "recycling": 0.88}
# Ambient thermal-load penalty: +0.45 % energy per degC above 25 degC.
TEMP_REF_C = 25.0
TEMP_COEF = 0.0045


def load_data():
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def calculate_ev_lca(
    data,
    state_name,
    discom_code=None,
    loss_mode="physical",
    vehicle_type="4W_SEDAN",
    battery_kwh=30.0,
    chemistry="LFP",
    second_life=True,
    recycling=True,
    # --- optional extensions (defaults reproduce the original behaviour exactly) ---
    ambient_temp_c=None,      # override of the state's IMD summer maximum
    congestion=1.0,           # urban congestion multiplier on EV Wh/km (1.00 - 1.45)
    lifetime_km=None,         # override of the segment lifetime distance
    grid_scale=1.0,           # grid decarbonisation pathway multiplier on the grid EF
    loss_reduction_pct=0.0,   # % of the distribution loss removed (policy lever)
):
    state = next((s for s in data["states"] if s["state"].lower() == state_name.lower()), None)
    if not state:
        return None

    base_ef = state["effective_grid_ef_g_kwh"] * grid_scale
    loss_pct = state["default_physical_loss_pct"] if loss_mode == "physical" else state["default_atc_loss_pct"]
    discom_label = "State Average"

    if discom_code:
        for d in state.get("discoms", []):
            if d["code"].lower() == discom_code.lower():
                loss_pct = d["physical_energy_loss_pct"] if loss_mode == "physical" else d["atc_loss_pct"]
                discom_label = d["code"]
                break

    loss_pct = loss_pct * (1.0 - loss_reduction_pct / 100.0)
    charging_ef = base_ef / (1.0 - loss_pct / 100.0)
    temp_c = state["summer_max_temp_c"] if ambient_temp_c is None else ambient_temp_c
    temp_factor = 1.0 + TEMP_COEF * (temp_c - TEMP_REF_C) if temp_c > TEMP_REF_C else 1.0

    veh = VEHICLE_SPECS[vehicle_type]
    ev_wh_km = veh["ev_wh_km"] * temp_factor * congestion
    km = veh["km"] if lifetime_km is None else lifetime_km

    ev_use_kg = ((ev_wh_km / 1000.0) * charging_ef * km) / 1000.0
    ice_total_kg = (veh["ice_g_km"] * km) / 1000.0

    bat_raw_kg = battery_kwh * BATTERY_EF[chemistry]
    bat_kg = bat_raw_kg
    if second_life:
        bat_kg *= CREDIT_FACTORS["second_life"]
    if recycling:
        bat_kg *= CREDIT_FACTORS["recycling"]

    ev_total_kg = ev_use_kg + bat_kg
    savings_kg = ice_total_kg - ev_total_kg

    # Carbon-parity distance: where cumulative EV emissions (battery burden up-front,
    # then use-phase) fall below the ICE baseline. None = not reached within lifetime.
    def parity(battery_burden_kg):
        ev_g_km = ev_wh_km / 1000.0 * charging_ef
        gap = veh["ice_g_km"] - ev_g_km
        if gap <= 0:
            return None
        if battery_burden_kg <= 0:
            return 0.0
        x = battery_burden_kg * 1000.0 / gap
        return round(x, 1) if x <= km else None

    return {
        "state": state["state"],
        "discom": discom_label,
        "loss_pct": round(loss_pct, 2),
        "charging_ef_g_kwh": round(charging_ef, 2),
        "ev_total_kg": round(ev_total_kg, 1),
        "ice_total_kg": round(ice_total_kg, 1),
        "savings_kg": round(savings_kg, 1),
        # --- additive detail fields (original keys above are unchanged) ---
        "ev_use_kg": round(ev_use_kg, 1),
        "battery_raw_kg": round(bat_raw_kg, 1),
        "battery_net_kg": round(bat_kg, 1),
        "ev_wh_km_effective": round(ev_wh_km, 2),
        "ice_g_km": veh["ice_g_km"],
        "lifetime_km": km,
        "parity_km_with_credit": parity(bat_kg),
        "parity_km_no_credit": parity(bat_raw_kg),
    }