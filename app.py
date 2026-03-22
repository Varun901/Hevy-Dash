import threading
import time
import os
from datetime import datetime
from collections import defaultdict

import pandas as pd
import requests
from flask import Flask, render_template, jsonify

# Flask app
app = Flask(__name__)

# Environment variables (set in Render dashboard)
HEVY_API_KEY = os.getenv("HEVY_API_KEY")
AUTO_REFRESH_INTERVAL = 1800  # 30 minutes

BASE_URL = "https://api.hevyapp.com/v1"

# Thread-safe cache
_cache_lock = threading.Lock()
_cache = {
    "workouts_df": None,
    "pr_data": {},
    "last_updated": None,
}


# ---------------------------
# Data fetching & parsing
# ---------------------------

def fetch_all_workouts():
    """Fetch all workouts from Hevy API, paginating through every page."""
    if not HEVY_API_KEY:
        print("[ERROR] HEVY_API_KEY is not set.")
        return None, {}

    headers = {
        "accept": "application/json",
        "api-key": HEVY_API_KEY,
    }

    all_workouts = []
    page = 1

    while True:
        url = f"{BASE_URL}/workouts?page={page}&pageSize=10"
        try:
            r = requests.get(url, headers=headers, timeout=10)
        except requests.RequestException as e:
            print(f"[ERROR] Request failed: {e}")
            break

        if r.status_code != 200:
            print(f"[ERROR] API returned {r.status_code}: {r.text}")
            break

        data = r.json()

        # Hevy API v1 uses "workouts" key; fall back to "items" for compatibility
        workouts = data.get("workouts", data.get("items", []))
        all_workouts.extend(workouts)

        page_count = data.get("page_count", 1)
        if page >= page_count:
            break
        page += 1

    return _parse_workouts(all_workouts)


def _parse_workouts(workouts):
    """Parse raw workout list into a DataFrame and a per-exercise PR dict."""
    rows = []
    # pr_tracker: {exercise_title: {date_str: max_weight_kg}}
    pr_tracker = defaultdict(dict)

    for w in workouts:
        try:
            date = datetime.fromisoformat(
                w.get("start_time", "").replace("Z", "+00:00")
            ).date()
        except Exception:
            date = None

        # Hevy v1 uses "title"; fall back to "name"
        name = w.get("title", w.get("name", "Unknown"))

        # Calculate volume from exercises/sets; fall back to API "volume" field
        volume = 0.0
        for ex in w.get("exercises", []):
            ex_title = ex.get("title", "Unknown Exercise")
            for s in ex.get("sets", []):
                w_kg = s.get("weight_kg") or 0
                reps = s.get("reps") or 0
                volume += w_kg * reps

                # Track max weight lifted per exercise per day
                if w_kg > 0 and date:
                    date_str = str(date)
                    current = pr_tracker[ex_title].get(date_str, 0)
                    if w_kg > current:
                        pr_tracker[ex_title][date_str] = w_kg

        if volume == 0:
            volume = w.get("volume", 0) or 0

        rows.append({"date": date, "name": name, "volume": float(volume)})

    df = (
        pd.DataFrame(rows)
        if rows
        else pd.DataFrame(columns=["date", "name", "volume"])
    )

    # Build PR data: only keep dates where a new all-time max was set
    pr_data = {}
    for ex, date_weights in pr_tracker.items():
        running_max = 0.0
        pr_entries = []
        for date_str, w_kg in sorted(date_weights.items()):
            if w_kg > running_max:
                running_max = w_kg
                pr_entries.append({"date": date_str, "weight": round(w_kg, 2)})
        if pr_entries:
            pr_data[ex] = pr_entries

    return df, pr_data


# ---------------------------
# Cache management
# ---------------------------

def refresh_cache():
    """Fetch latest data from the API and update the in-memory cache."""
    print(f"[Refresh] Fetching workouts at {datetime.now()}")
    df, pr_data = fetch_all_workouts()
    with _cache_lock:
        if df is not None and not df.empty:
            _cache["workouts_df"] = df
            _cache["pr_data"] = pr_data
            _cache["last_updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            print(f"[Refresh] Cached {len(df)} workouts, {len(pr_data)} exercises.")
        else:
            print("[Refresh] No data fetched.")


def auto_refresh_loop():
    """Background thread: refresh cache every AUTO_REFRESH_INTERVAL seconds."""
    while True:
        refresh_cache()
        time.sleep(AUTO_REFRESH_INTERVAL)


# ---------------------------
# Flask routes
# ---------------------------

@app.route("/")
def dashboard():
    with _cache_lock:
        df = _cache["workouts_df"]
        last_updated = _cache["last_updated"]

    # Blocking fetch on first request if cache is still empty
    if df is None:
        refresh_cache()
        with _cache_lock:
            df = _cache["workouts_df"]
            last_updated = _cache["last_updated"]

    stats = {}
    if df is not None and not df.empty:
        stats = {
            "total_workouts": len(df),
            "total_volume": f"{int(df['volume'].sum()):,}",
            "last_workout": str(df["date"].max()),
        }

    return render_template("dashboard.html", stats=stats, last_updated=last_updated)


@app.route("/pr_data")
def pr_data():
    with _cache_lock:
        return jsonify(_cache["pr_data"])


@app.route("/volume_data")
def volume_data():
    with _cache_lock:
        df = _cache["workouts_df"]

    if df is None or df.empty:
        return jsonify({"labels": [], "values": []})

    df = df.copy()
    df["date"] = pd.to_datetime(df["date"])
    weekly = (
        df.sort_values("date")
        .set_index("date")
        .resample("W")["volume"]
        .sum()
        .reset_index()
    )

    return jsonify(
        {
            "labels": weekly["date"].dt.strftime("%Y-%m-%d").tolist(),
            "values": [round(v, 1) for v in weekly["volume"].tolist()],
        }
    )


@app.route("/recent_workouts")
def recent_workouts():
    with _cache_lock:
        df = _cache["workouts_df"]

    if df is None or df.empty:
        return jsonify([])

    recent = df.sort_values("date", ascending=False).head(10)
    return jsonify(
        [
            {
                "date": str(row["date"]),
                "name": row["name"],
                "volume": round(row["volume"], 1),
            }
            for _, row in recent.iterrows()
        ]
    )


@app.route("/refresh")
def manual_refresh():
    refresh_cache()
    with _cache_lock:
        return jsonify({"status": "ok", "updated_at": _cache["last_updated"]})


# ---------------------------
# Startup — runs under both
# `python app.py` and gunicorn
# ---------------------------

_bg_thread = threading.Thread(target=auto_refresh_loop, daemon=True)
_bg_thread.start()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)))
