# Atlas Pulse

An interactive editorial telemetry cockpit and load-test control room for MongoDB Atlas (`udb_assignment.readings`), built with vanilla ES modules, GSAP + ScrollTrigger, Chart.js, and FastAPI.

## What It Does

Atlas Pulse transforms the Python load-testing pipeline (`generator.py`, `monitor.py`, `puller.py`, `gauge_updater.py`, `reset.py`) into a two-mode visual web interface:

- **Interactive Story & Mouse Reveal (Chapters 0–5)**:
  - **Ch. 0 Hero**: Architectural dark grid (`#0E0E11`) with corner registration marks and a multi-lobe smooth cursor reveal uncovering a real-time generative coral telemetry canvas underneath (scroll reveal on touch devices; honors `prefers-reduced-motion`).
  - **Ch. 1–2 Capsule Envelope -> Twenty Workers**: Scroll-pinned physical envelope whose flap lifts before tilted sensor document cards fly out as dark transitions into muted coral (`#C94B45`).
  - **Ch. 3 Throughput Wave**: Document cards converge into a rolling 60-sample `inserts/s` Chart.js graph.
  - **Ch. 4 Resource Budget**: Host script RSS memory, upload/download bandwidth (`KB/s`), and an Atlas 512 MB free-tier storage gauge (`dataSize + indexSize`, skipping `admin`, `local`, `config`) with a 90% (`460.8 MB`) safety threshold.
  - **Ch. 5 Stream & Inspector**: Mouse-reveal sensor sparklines (`temperature`, `humidity`, `pressure`, velocity) plus a live document feed with metric quick-filter chips and instance PID dropdown filtering.
- **Ch. 6 Control Room**:
  - Manage `1` to `20` `generator.py` workers with duplicate prevention, live scaling, per-process `(estimated)` upload rates, and full child cleanup on exit.
  - External worker detection warns and blocks Start/Reset if scripts such as `pipeline.py` or standalone `generator.py` are already running, without ever killing external processes.
  - Automatic stop at **90%** storage (`460.8 MB`) with an explicit cutoff reason banner.
  - Safe Reset requires typing exact `DELETE` and drops **only** `udb_assignment.readings` (never touches `bms`).

---

## Architecture & Modes

| Mode | Where It Runs | Data Source | Controls |
|---|---|---|---|
| **Local Mode** | `http://127.0.0.1:8000/` via FastAPI + `/ws` | Real local Python processes & MongoDB Atlas cluster | Start / Scale / Stop real `generator.py` workers (`1–20`) + typed `DELETE` Reset |
| **Demo Mode** | Static `/web` deployment (e.g., Vercel) or `?demo=1` | Client-side simulator (`web/js/demo-simulator.js`) modelled on realistic Atlas load ranges | **Start/Stop Simulation** only; persistent `Demo data - simulated` badge; real Reset disabled; zero calls to `localhost`, `/api`, or `/ws` |

---

## Local Setup & Run

1. **Install Python dependencies**:
   ```bash
   pip install -r requirements.txt
   ```
2. **Ensure `config.py` defines `MONGO_URI`** (gitignored; never commit or share):
   ```python
   MONGO_URI = "mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority"
   ```
3. **Start the local FastAPI backend** (binds strictly to `127.0.0.1` and serves `/web`, `/api/*`, and `/ws`):
   ```bash
   uvicorn backend.app:app --host 127.0.0.1 --port 8000
   ```
4. Open **`http://127.0.0.1:8000/`** in your browser.

> **Note**: Do not run `gauge_updater.py` alongside the FastAPI server — the collector already updates `udb_assignment.storage_status` every 10 seconds while sampling telemetry every 2 seconds.

---

## Demo Mode (Static Preview & Vercel)

When `/web` is hosted on any non-loopback origin (or opened locally with `?demo=1`), `web/js/mode-provider.js` automatically boots Demo Mode without making any network calls to `localhost`, `/api`, or `/ws`:

- Displays a persistent **`Demo data - simulated`** badge in the top navigation bar, plus simulation notices in Chapter 3, Chapter 5, and Chapter 6.
- Simulates realistic sensor readings (`20–45°C`, `30–90%`, `980–1030 hPa`), worker RSS (`~40 MB/worker`), throughput (`~45–55 docs/s` per simulated worker), estimated bandwidth, and storage progression.
- **Start Simulation** / **Stop Simulation** and the `1–20` worker slider drive the client-side simulation.
- **Reset Unavailable**: Real database reset is disabled in Demo Mode.

---

## Deploying `/web` to Vercel (Static Site Only)

Deploy **only** the `/web` folder — never deploy `backend/`, `config.py`, `.py` scripts, or environment secrets. A root `.vercelignore` excludes everything outside `/web`, and `web/vercel.json` sets static security headers including `Content-Security-Policy: ... connect-src 'none'`.

### Option A: Vercel CLI
```bash
cd web
vercel --prod
```
- When prompted for framework/build settings: choose **Other** (no build command, output directory `.`).

### Option B: Vercel Git Integration
1. Push your repository (**verify `.gitignore` ignores `config.py`** and run a secrets check first).
2. Create a new project in Vercel, set **Root Directory** to `web`.
3. Set **Framework Preset** to `Other`, leave **Build Command** empty, and set **Output Directory** to `.`.
4. Deploy with **zero environment variables** (`MONGO_URI` is not needed and must never be added to Vercel).

---

## Screenshots

| Hero Mouse Reveal | Envelope Transition & Cards |
|---|---|
| ![Atlas Pulse Hero](docs/screenshots/hero-reveal.png) | ![Envelope Transition](docs/screenshots/envelope-cards.png) |

| Throughput Spike Chart | Resource Budget & 512 MB Gauge |
|---|---|
| ![Throughput Spike](docs/screenshots/spike-chart.png) | ![Resource Budget Gauge](docs/screenshots/resource-gauge.png) |

| Stream Reveal & PID Feed | Control Room (Local Live) |
|---|---|
| ![Stream Reveal and Live Feed](docs/screenshots/stream-feed.png) | ![Control Room Live](docs/screenshots/control-room.png) |

| Demo Mode (Static Simulation) | |
|---|---|
| ![Demo Mode Control Room](docs/screenshots/demo-controls.png) | |
