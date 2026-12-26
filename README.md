# Counter

A fast, one-handed field sales web app for **BDMs (Business Development Managers)** visiting iPhone retail shops across Tamil Nadu, plus a problem-first **Manager** view.

Built with **Python 3 standard library**, **SQLite**, and **plain HTML/CSS/JS** — no frameworks and no `pip install` required.

---

## Requirements & Python Version

- **Python**: Python 3.10+ (built and tested on **Python 3.14.4**)
- **Dependencies**: None (standard library only: `http.server`, `sqlite3`, `csv`, `json`, `math`, `unittest`)

---

## Try it Live Link

Live: https://intersect-bdm.onrender.com

Free hosting sleeps when idle, so the first load can take up to a minute.
Visits you save are reset when the server restarts or sleeps.

## Run Locally

1. Start the server:
   ```bash
   python3 server.py
   ```
   By default it listens on `0.0.0.0:8000`. To use a custom port:
   ```bash
   PORT=8080 python3 server.py
   ```
2. Open `http://localhost:8000` in your browser.
3. On first start, `server.py` automatically creates `counter.db`, cleans and loads the 4 CSVs in `data/`, and seeds 3 clearly marked `[Sample]` visits and promises.

### Run Tests

```bash
python3 -m unittest discover -s tests -v
```

---

## Key Features

- **Role Picker ("Who are you?")**: 12 Tamil Nadu BDMs + Manager, no passwords.
- **BDM Home**: Top 7 shops to visit, ranked by `usual - July`, where `usual` is the average of the best 3 months from Feb–Jun (missing billing rows = `0` units), with a plain-English reason for each. Logic lives in [ranking.py](ranking.py) with unit tests.
- **Shop Page**: Owner name, clickable phone, 6-month bar chart, last visit, open promises, and **Signature 1 ("Start with this")** — one opening sentence built from that shop's real numbers.
- **Visit Check-in**:
  - Opens with **"Were these promises kept?"** if open promises exist.
  - **Signature 2 (30 m nearby-shop warning)**: Warns and lets the BDM switch if another shop is within 30 m.
  - Records time, GPS/shop coordinates, owner confirmation, outlet-type checklist (max 5 items), reason for drop, promises from both sides with due dates, money collected, and next order.
- **Owner Handshake (Signature 3)**: Separate **Simulated Owner Handshake** screen showing agreed promises in **Tamil and English** with a 4-digit code. Visits confirm only when the BDM enters the code, or can be marked `unconfirmed` if the owner is busy or the shop is closed.
- **Manager View**: Problems first — unconfirmed visits, overdue promises, and big-drop shops not visited recently — plus `Visits` (duration, distance from shop, status), `Quiet shops`, and `BDMs`.

---

## Assumptions

- **Today's date** is fixed at **`2026-07-31`** (`31 July 2026`) to match the `2026-02` through `2026-07` dataset.
- **Town normalization**: Messy spellings (`CBE`, `Mdu`, `Madras`, `Nellai`, `Tanjore`, `Tiruchirappalli`, `Tiruppur`) are normalized to the 12 BDM territories, and all 820 outlets are assigned to a BDM by town.
- **Missing data**: Missing billing rows mean `0` units. Missing phone numbers, coordinates, or credit days are stored as `NULL` and shown as `"Not listed"` — no financial balances or amounts owed are ever invented.
- **Simulated handshake**: The 4-digit owner handshake is explicitly labeled as simulated; no real SMS/OTP is sent.

---

## What Was Left Out

- User authentication / passwords (deliberately omitted for fast field access).
- Real SMS / WhatsApp OTP delivery for the Owner Handshake.
- Offline IndexedDB sync queue for zero-network areas.
- Live map tiles or turn-by-turn routing.

---

## What's Next

- Send the Owner Handshake code and Tamil/English summary via WhatsApp Business API or SMS.
- Add offline visit queueing with background sync when signal returns.
- Connect nightly ERP billing & collection feeds so credit exposure and July-to-date numbers stay live.

---

## Deploy on Render

1. Push this repository to GitHub or GitLab.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New + → Web Service** and connect the repository.
3. Configure the service:
   - **Environment / Runtime**: `Python 3`
   - **Build Command**: `python3 --version` (no dependencies to install)
   - **Start Command**: `python3 server.py`
4. Render automatically sets the `PORT` environment variable, which `server.py` reads and binds to `0.0.0.0`.
5. *(Optional for persistent SQLite data across restarts)*: Add a **Persistent Disk** mounted at `/var/data` and set the environment variable:
   - `DB_PATH=/var/data/counter.db`
