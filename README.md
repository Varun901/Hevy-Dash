# Hevy Workout Dashboard

A personal fitness dashboard that pulls your workout history from the [Hevy](https://hevy.com) API and displays it as an interactive web app.

## Features

- **Stats overview** — total workouts logged, total volume lifted, and date of last workout
- **Weekly volume trend** — interactive line chart showing volume (kg) aggregated by week
- **Personal records tracker** — per-exercise PR chart with a searchable dropdown; only plots dates where a new all-time max was set
- **Recent workouts table** — last 10 sessions with date, name, and volume
- **Dark / light mode** — toggle persisted in `localStorage`
- **Manual refresh** — fetch the latest data on demand without waiting for the auto-refresh cycle
- **Auto-refresh** — background thread re-fetches all data every 30 minutes

## Tech stack

| Layer | Library |
|---|---|
| Backend | Python · Flask · pandas |
| API client | requests |
| Charts | Chart.js 4 (CDN, no build step) |
| Production server | gunicorn |
| Hosting | Render |

## Project structure

```
.
├── app.py                  # Flask app, API fetching, JSON endpoints
├── requirements.txt
├── render.yaml             # Render deployment config
├── templates/
│   └── dashboard.html      # Jinja2 template
└── static/
    ├── css/style.css       # Styles + dark-mode variables
    └── js/dashboard.js     # Chart.js rendering, theme toggle, refresh
```

## API endpoints

| Route | Description |
|---|---|
| `GET /` | Renders the dashboard HTML with server-side stats |
| `GET /volume_data` | Weekly volume totals as `{labels, values}` JSON |
| `GET /pr_data` | Per-exercise PR history as `{exercise: [{date, weight}]}` JSON |
| `GET /recent_workouts` | Last 10 workouts as `[{date, name, volume}]` JSON |
| `GET /refresh` | Triggers an immediate cache refresh and returns `updated_at` |

## Local setup

**Prerequisites:** Python 3.9+

```bash
# 1. Clone the repo
git clone https://github.com/Varun901/Hevy-Dash.git
cd Hevy-Dash

# 2. Install dependencies
pip install -r requirements.txt

# 3. Set your Hevy API key
export HEVY_API_KEY=your_api_key_here

# 4. Run
python app.py
```

Open `http://localhost:5000` in your browser.

Your Hevy API key is available at **hevy.com → Settings → Developer**.

## Deploying to Render

1. Fork or push this repo to GitHub.
2. In the [Render dashboard](https://render.com), create a new **Web Service** and connect the repo.
3. Render will auto-detect `render.yaml` and configure the service.
4. Add the environment variable `HEVY_API_KEY` under **Environment** in the Render dashboard.
5. Deploy — the app will be live at your Render URL.

The `render.yaml` already sets the correct build and start commands:

```yaml
buildCommand: pip install -r requirements.txt
startCommand: gunicorn app:app --workers 1 --bind 0.0.0.0:$PORT
```

## How data is fetched

On startup a background daemon thread immediately fetches all workout pages from the Hevy API (`GET /v1/workouts` with pagination) and caches the result in memory. It repeats this every 30 minutes. The first page load will block briefly if the cache is still empty.

Volume is calculated from raw set data (`weight_kg × reps`), so the totals reflect actual work done rather than any pre-computed field. PRs are computed by walking each exercise's history in date order and recording only dates where a new maximum weight was reached.
