# Deploying Stock Kini

Stock Kini is a Next.js 16 app with a PostgreSQL database. It needs two things wherever it runs:

| Setting | What it is |
| --- | --- |
| `DATABASE_URL` | Connection string of a Postgres database |
| `AUTH_SECRET` | A long random string that signs logins |

Optional: `SUPERUSER_NAME` / `SUPERUSER_PASSWORD` (default **Zabir** / **54105410**), `CRON_SECRET`, `DATABASE_SSL=0` for a local Postgres without SSL.

The app creates its own tables and the superuser the first time it is opened. You do not have to run any SQL by hand.

Make a random secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Updating an existing installation (v2 → v2.1)

1. Replace the changed files in your GitHub repository (only the files in the changed-files zip; the folder structure inside it matches the project). Vercel redeploys by itself.
2. Open the site once. The database updates itself: new columns for avatars, boards and the company list are added, and the industries that the old "Fill industries" button set wrongly (for example IDLC shown as Textile) are cleared.
3. Sign in as the superuser, go to **Superuser → Market data** and press **Load full company list from DSE**. It reads DSE's list of all ~630 listed securities with the correct sector, category and board, so every industry is repaired and companies that did not trade today appear on the market board. (It also runs on its own once a week.)
4. Optional: **Superuser → Users → Give avatars to accounts without one** adds a pattern avatar to everyone who signed up before v2.1. Each user can change theirs in **Account → Avatar**.
5. If DSE's site is down or still wrong for some company, fix it in **Superuser → Companies & logos** (click the company) or import a CSV there. Industries you set by hand are never overwritten by DSE syncs.

Nothing is lost: users, trades, reasoning, notes and forecasts stay as they were.

## Updating an existing installation (v1 → v2)

1. Replace the changed files in your GitHub repository (see the list you were given, or upload the whole folder again).
2. Vercel redeploys by itself after the push.
3. Open the site once. The database updates itself: the new dividend table and columns are added, and the old setting that made reasoning mandatory is switched off (turn it back on in **Superuser → Trading rules** if your instructor wants it).
4. In **Superuser → Market data**, press **Load full company list from DSE** (called “Fill industries” in v2), **Load P/E for all**, **Load company profiles** and **Scan announcements for dividends**.

Nothing is lost: users, trades, reasoning, notes and forecasts stay as they were.

---

## Part A: Vercel (free Hobby plan)

You need a free GitHub account and a free Vercel account (sign in to Vercel with GitHub).

### 1. Put the code on GitHub

1. Unzip `stock-kini.zip`.
2. On github.com, click **New repository**, name it `stock-kini`, keep it **Private**, and create it without a README.
3. In a terminal inside the unzipped folder:

```bash
git init
git add .
git commit -m "Stock Kini"
git branch -M main
git remote add origin https://github.com/<your-username>/stock-kini.git
git push -u origin main
```

(No terminal? On the empty repository page choose **uploading an existing file** and drag in everything from the folder except `node_modules`.)

### 2. Create the project on Vercel

1. Go to vercel.com → **Add New… → Project** → pick the `stock-kini` repository → **Import**.
2. Framework preset: **Next.js** (detected automatically). Leave build settings as they are.
3. Do **not** deploy yet; first add the database (step 3). If you already clicked Deploy, that is fine: the first deploy will just show “database is not reachable” until step 3 is done and you redeploy.

### 3. Add a free Postgres database (Neon)

1. In the Vercel project, open the **Storage** tab → **Create Database** → choose **Neon** (Serverless Postgres) → **Continue**.
2. Plan: **Free**. Region: **Singapore (ap-southeast-1)**, the closest to Dhaka. Name it `stockkini`.
3. Connect it to the project for **Production**, **Preview** and **Development**.

Vercel now adds `DATABASE_URL` (and a few `PG…` variables) to the project automatically. Stock Kini uses `DATABASE_URL`.

### 4. Add the other environment variables

Project → **Settings → Environment Variables**. Add:

| Name | Value |
| --- | --- |
| `AUTH_SECRET` | the random string from above |
| `CRON_SECRET` | another random string |
| `SUPERUSER_PASSWORD` | `54105410` (or a new password of your choice) |

### 5. Deploy

**Deployments → Redeploy** (or push any commit). When it finishes, open the URL Vercel gives you, e.g. `https://stock-kini-yourname.vercel.app`.

### 6. First run: load market data

1. Sign in as **Zabir** / **54105410**.
2. Go to **Superuser → Market data**:
   1. **Refresh live prices**: fills the market board with today's DSE prices.
   2. **Load price history**: pick the date range you need (for the assignment, at least from the start of the semester; one or two years makes the charts and forecasts much better) and press the button. It loads one month per request, so keep the tab open; a year takes a few minutes.
   3. **Load full company list from DSE** and **Load P/E for all**: each reads one DSE page, so they are quick and work even if company pages are blocked. The company list sets every company's industry, category and board, and adds companies that have not traded yet.
   4. **Load company profiles**: names, categories, capital, NAV and websites (websites are used to fetch each company's logo). It tries each company's page on dse.com.bd, then DSE's older site. Companies that fail move to the back of the queue and are retried two hours later, and the log shows DSE's exact error for each. Use **Test one company** to check a single code. **Pause**, **Resume** and **Stop** work on every long job.
   5. **Update index members**: marks which shares are in DSEX, DS30 and DSES.
   6. **Scan announcements for dividends**: reads DSE announcements for record dates and cash or stock dividends. These are credited automatically to everyone who held settled shares on the record date.
3. Check **Trading rules** and change anything your instructor specifies (commission, starting balance, per-day limits, whether back-dated trades are allowed).
4. Share the URL with classmates. They create their own accounts on the sign-up page.

### What runs automatically

* **While someone has Stock Kini open** during DSE hours, the server fetches fresh prices at most every 30 seconds and fills open limit orders.
* **Every trading day at about 15:30 Dhaka time** a Vercel Cron job (`vercel.json`) stores the closing prices and index values, fills any missing days, refreshes a few company profiles, records newly announced dividends and expires unfilled orders. On the Hobby plan Vercel runs cron jobs **once per day**, and it may start any time **within the scheduled hour**, which is fine here.
* Closing prices are also stored the first time anyone opens the app after the bell, so a missed cron run does not lose a day.

### Free-tier limits to know

* **Neon Free**: 1 GB of storage per project. Stock Kini uses about 15 to 20 MB per year of DSE history, so several years fit easily. The database sleeps after 5 minutes without use; the first page after a pause takes a second or two longer.
* **Vercel Hobby**: functions can run up to 300 seconds; Stock Kini keeps every request under 60 seconds by loading history month by month. Hobby is for personal, non-commercial projects, which a class assignment is.
* The region is pinned to Singapore (`"regions": ["sin1"]` in `vercel.json`) so requests to DSE and to Neon are fast. If you pick a different Neon region, change it there too.

### Troubleshooting on Vercel

| You see | Do this |
| --- | --- |
| “The database is not reachable” | `DATABASE_URL` is missing or wrong. Check Settings → Environment Variables, then redeploy. |
| “AUTH_SECRET must be set” | Add `AUTH_SECRET` (16+ characters) and redeploy. |
| Market board says the last attempt to reach DSE failed | DSE's site may be down or changed. Look at Superuser → Market data → **DSE connection** for the exact error. Stock Kini tries DSE's current site (dse.com.bd) and then the legacy site (old.dsebd.org). You can set `DSE_BASE_URL` / `DSE_LEGACY_URL` if DSE moves again, or import prices from CSV in the same screen. |
| “Loading company profiles … returned nothing” | Fixed in v2. If profiles still fail, open the **Last profile errors** list under DSE connection. Industries, P/E and dividends do not depend on the profile pages. |
| Logos show as coloured initials | That company has no website on its DSE profile yet, or its site has no icon. Upload the official logo in Superuser → **Companies & logos**. |
| Cron job not running | Vercel → project → **Settings → Cron Jobs** should list `/api/cron/daily`. You can run the same work any time with **Run the daily close job now**. |

---

## Part B: Run it on your own computer

### 1. Install the tools

* **Node.js 20.9 or newer** (LTS from nodejs.org). Check with `node -v`.
* **PostgreSQL 14 or newer**, one of:
  * **Windows / macOS**: the installer from postgresql.org (remember the password you set for the `postgres` user), or
  * **Docker**: `docker run -d --name stockkini-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=stockkini -p 5432:5432 postgres:16`, or
  * **No local Postgres at all**: create a free Neon project at neon.com and use its connection string.

### 2. Create the database

With the postgresql.org installer, open **SQL Shell (psql)** or pgAdmin and run:

```sql
CREATE DATABASE stockkini;
```

(The Docker command above already created it.)

### 3. Configure

In the unzipped `stock-kini` folder, copy `.env.example` to `.env` and edit it:

```
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/stockkini
AUTH_SECRET=paste-a-random-string-here
SUPERUSER_NAME=Zabir
SUPERUSER_PASSWORD=54105410
CRON_SECRET=another-random-string
```

### 4. Install and start

```bash
npm install
npm run db:setup      # optional: creates tables and the superuser now and confirms the connection
npm run dev           # development mode, http://localhost:3000
```

For a faster, production-like run:

```bash
npm run build
npm start             # http://localhost:3000
```

Then follow **Part A, step 6** to load market data.

### 5. Daily closing prices on your own computer

There is no Vercel Cron locally. Either:

* open Stock Kini once after 14:00 on trading days (closing prices are stored on that visit), or
* press **Superuser → Market data → Run the daily close job now**, or
* schedule a request to `http://localhost:3000/api/cron/daily?secret=YOUR_CRON_SECRET` (Windows Task Scheduler or `cron`), e.g. daily at 15:30.

### 6. Using it from your phone on the same Wi-Fi

Start with `npm run dev -- -H 0.0.0.0`, find your computer's IP (`ipconfig` on Windows), and open `http://<that-ip>:3000` on the phone. On Android you can then use Chrome's menu → **Add to Home screen** to get an app icon.

---

## Backups

* Every user can download a full backup (JSON) from **Account → Backups** or **Reports**, and import it again on any Stock Kini installation (merge or replace).
* For the whole database, the superuser can use **Superuser → Database → Download backup (JSON)** (with or without price history) and **Restore from backup** (merge, or replace table by table; you type RESTORE to confirm). The file contains password hashes, so keep it private.
* Neon's built-in restore points, or locally `pg_dump stockkini > stockkini.sql`, also work.

### Fixing data by hand (superuser)

* **Superuser → Database** lists every table. Click a row to edit it, add rows, delete rows, filter by user and download any table as CSV. When you edit a transaction (the `ledger` table), its amounts and commission are recalculated and the whole account is checked again; if the change would make cash negative or sell shares that were not held, you are warned and can choose **Save anyway**.
* **Superuser → Companies & logos** lists all companies (not only those traded today) with filters such as *No industry* and *No profile*, and imports companies, dividends, day-end prices or index values from CSV. Demo files are in `public/templates/` and can be downloaded from that page.

## Security notes

* Change the superuser password after the first login if the URL will be shared widely (set `SUPERUSER_PASSWORD` before the first run, or change it in Account → Password).
* Passwords are stored as bcrypt hashes; one-tap logins store only a hash of the device token.
* Never commit your `.env` file. It is already in `.gitignore`.
