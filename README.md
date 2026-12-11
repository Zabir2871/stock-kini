# Stock Kini

Practice trading on the **Dhaka Stock Exchange** with real prices and fictional money, built for coursework: every trade carries your reasoning, and the end-of-semester report is one click away.

**Deploy:** see [DEPLOY.md](DEPLOY.md) (Vercel free tier, or your own computer).

## What it does

**Market**
* Live board of every DSE instrument (shares, mutual funds, bonds) with filters by industry, category (A/B/G/N/Z), index membership and watchlist; refreshes every 30 s while DSE is open.
* Back and forward arrows (or ← → keys) step through every stored session; any past board can be traded at that day's closing price.
* DSEX, DSES, DS30 cards, breadth, turnover; index history charts with turnover, comparison, intraday ticks and a monthly-returns heatmap.
* Sector and industry indices built from stored closes (market-cap weighted, base 1000), a market treemap, and top movers.

**Company pages**
* Candlestick, Heikin-Ashi, line and area charts; SMA 20/50/200, EMA, Bollinger bands, trend line, support/resistance, DSEX overlay; volume, RSI, MACD, OBV, ATR panes; your own trades marked on the chart; PNG export.
* Risk and returns: return histogram, drawdown, rolling volatility, strength against DSEX, weekday pattern, Sharpe, beta, CAGR.
* Fundamentals from DSE: EPS, NAV, P/E, capital, shareholding pie, EPS history, dividend history, peers. Company news and announcements.
* **Forecast**: 12 models (naive, drift, moving average, exponential smoothing, damped Holt, linear, polynomial and exponential-trend regression, ARIMA(p,1,0), Monte Carlo GBM, k-nearest pattern match, ensemble), each with a 95% band. “Test on the past” replays any model from an earlier date against what really happened; “Test all 12 models” ranks them for that company by walk-forward error. Forecasts can be saved and are graded as real prices arrive.

**Trading (DSE rules)**
* Market, limit and past-close orders; Sunday to Thursday session hours; circuit-breaker bands by price tier; ৳0.10 tick; T+2 settlement (T+3 for Z) before shares can be sold; no short selling; quantity limited to what the market actually traded; brokerage commission; optional per-company daily limits, order-size and position caps. Every rule is adjustable by the superuser.
* Each order requires a written reason and tags; the price, SMA 20/50, RSI, P/E, 52-week range, circuit band and any attached forecast are saved with it.

**Portfolio dashboard**
* Value, cash, profit, realised/unrealised, dividends, fees; account growth vs money put in; time-weighted return vs DSEX; allocation; industry split; profit by company; drawdown; daily returns; Sharpe, Sortino, beta, volatility; Monte Carlo projection and per-holding forecasts; open orders; closed trades; watchlist.
* Balance adjustments (fictional money) are written to the journal automatically. Dividends and bonus shares can be recorded.

**Journal and reports**
* Every transaction with its reasoning and market context; all orders; research notes; saved forecasts.
* Downloads: **PDF**, **Excel** (with formulas and charts), **Word**, **PNG** summary, **CSV**, **JSON**. Full backups import back in (merge or replace) after being checked for consistency.

**Accounts**
* Everyone signs up; “keep me signed in” and one-tap saved logins per device.
* Superuser **Zabir** (password from `SUPERUSER_PASSWORD`, default `54105410`): all accounts, view any student's portfolio/journal/reports, adjust balances, reset or disable accounts, edit trading rules, load and repair market data, upload official logos, activity log.

**Power-user keys**: `/` or `Ctrl K` search, `g m` / `g p` / `g j` / `g r` / `g a` go to pages, `b` / `s` buy / sell, `f` forecast, `?` list.

## Where the data comes from

Prices, indices, company profiles and news are read from DSE's own website: its current JSON API at dse.com.bd, falling back to the legacy pages at old.dsebd.org (the endpoints follow the open-source `bdshare` project). DSE does not publish an official public API, so if its site changes, Superuser → Market data shows which reader failed and prices can be imported from CSV.

Company logos come from DSE's profile or the company's own website icon; anything missing can be uploaded by the superuser.

## Tech

Next.js 16 (App Router), React 19, PostgreSQL (`pg`), Apache ECharts, Tailwind CSS 4, jsPDF, ExcelJS, docx. No paid services.
