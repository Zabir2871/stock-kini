# Stock Kini

Practice trading on the **Dhaka Stock Exchange** with real prices and fictional money, built for coursework: every trade carries your reasoning, and the end-of-semester report is one click away.

**Deploy:** see [DEPLOY.md](DEPLOY.md) (Vercel free tier, or your own computer).

## What it does

**Market**
* Live board of every DSE-listed security (shares, mutual funds, corporate and treasury bonds on every trading board, about 630), including companies that have not traded today, with filters by industry, category (A/B/G/N/Z), board, index membership and watchlist; refreshes every 30 s while DSE is open.
* Back and forward arrows (or ← → keys) step through every stored session; any past board can be traded at that day's closing price.
* DSEX, DSES, DS30 cards, breadth, turnover; index history charts with turnover, comparison, intraday ticks and a monthly-returns heatmap.
* For companies you hold, the board shows what you would make **if you sold that day** (live, or on any past day), after commission and including dividends received, plus a total for all holdings.
* Sector and industry indices built from stored closes (market-cap weighted, base 1000), a market treemap, and top movers.

**Company pages**
* Choose any date range (presets or from/to dates). Tap any day on a chart to buy or sell at that day's close, place a market or limit order, or use the day in the profit calculator.
* **Profit calculator**: buy on one date, sell on another (shares or a Taka amount); commission both ways, dividends by record date, return and yearly rate. Sell dates in the future use a forecast model with a 95% range.
* Candlestick, Heikin-Ashi, line and area charts; SMA 20/50/200, EMA, Bollinger bands, trend line, support/resistance, DSEX overlay; volume, RSI, MACD, OBV, ATR panes; your own trades marked on the chart; PNG export.
* Risk and returns: return histogram, drawdown, rolling volatility, strength against DSEX, weekday pattern, Sharpe, beta, CAGR.
* Fundamentals from DSE: EPS, NAV, P/E, capital, shareholding pie, EPS history, dividend history, peers. Company news and announcements.
* **Forecast**: 14 models (naive, drift, moving average, simple exponential smoothing, Theta, damped Holt, Holt-Winters with a weekly pattern, linear, polynomial and exponential-trend regression, ARIMA(p,1,0), Monte Carlo GBM, k-nearest pattern match, ensemble), each with a 95% band. “Test on the past” replays any model from an earlier date against what really happened; “Test all 14 models” ranks them for that company by walk-forward error. Forecasts can be saved and are graded as real prices arrive. A table shows the expected profit and yield of buying now and selling on each forecast day, with an order button on each row.

**Trading (DSE rules)**
* Market, limit and past-close orders; Sunday to Thursday session hours; circuit-breaker bands by price tier; ৳0.10 tick; T+2 settlement (T+3 for Z) before shares can be sold; no short selling; quantity limited to what the market actually traded; brokerage commission; optional per-company daily limits, order-size and position caps. Every rule is adjustable by the superuser.
* Each order can carry a written reason (optional unless the superuser requires it). Tapping one of 28 reasoning tags writes a sentence from the real figures (moving averages, RSI, MACD, P/E against peers, NAV, dividends, forecast, DSEX trend, risk, portfolio weight…), and tapping it again removes it; the price, SMA 20/50, RSI, P/E, 52-week range, circuit band and any attached forecast are saved with it.

**Portfolio dashboard**
* Value, cash, profit, realised/unrealised, dividends, fees; account growth vs money put in; time-weighted return vs DSEX; allocation; industry split; profit by company; drawdown; daily returns; Sharpe, Sortino, beta, volatility; Monte Carlo projection and per-holding forecasts; open orders; closed trades; watchlist.
* Balance adjustments (fictional money) are written to the journal automatically.
* **Dividends by record date**: read from DSE announcements (or added by the superuser or a student). Credited only for shares held and settled on the record date; shares sold before it get nothing. Bonus shares are added too. They count in holding profit, the equity curve and the report.

**Journal and reports**
* Every transaction with its reasoning and market context; all orders; research notes; saved forecasts.
* Downloads: **PDF**, **Excel** (with formulas and charts), **Word**, **PNG** summary, **CSV**, **JSON**. Full backups import back in (merge or replace) after being checked for consistency.
* **Report contents**: give the report a title, choose any of 11 charts (account value, vs DSEX, allocation, industry split, profit by company, drawdown, daily and monthly returns, cash vs shares, trading activity, dividends) plus price charts of any traded company with your buys and sells marked, put them in any order, and choose which sections go in. The choice is remembered on the device.

**Help**
* Every section title has an ⓘ, and figures and column headings have dotted underlines: hover, focus or tap them for a plain explanation. The Help page (`g h`) explains each part of the site and has a searchable glossary of about 140 terms.

**Accounts**
* Everyone signs up; “keep me signed in” and one-tap saved logins per device.
* Automatic pattern avatars (nakshi-kantha style motifs) for new accounts; users can pick another pattern or upload a picture, and the superuser can assign one to anyone.
* Superuser **Zabir** (password from `SUPERUSER_PASSWORD`, default `54105410`): all accounts, view any student's portfolio/journal/reports, adjust balances, reset or disable accounts, edit trading rules, load and repair market data, upload official logos, activity log.
* **Database editor**: browse, search, edit, add and delete rows in every table (transactions are recalculated and re-checked), CSV per table, whole-database JSON backup and restore.
* **Companies & logos**: every company in the database, with industry, category, board, figures and logo editing, plus CSV import of companies, dividends, prices and indices from other sources (demo CSVs included).

**Power-user keys**: `t` show or hide the price ribbon (also a switch in the side bar and an icon on phones), `/` or `Ctrl K` search, `g m` / `g p` / `g j` / `g r` / `g a` / `g h` go to pages, `b` / `s` buy / sell, `f` forecast, `?` list.

## Where the data comes from

Prices, indices, company profiles and news are read from DSE's own website: its current JSON API at dse.com.bd, falling back to the legacy pages at old.dsebd.org (the endpoints follow the open-source `bdshare` project). DSE does not publish an official public API, so if its site changes, Superuser → Market data shows which reader failed and prices can be imported from CSV.

Company logos come from DSE's profile or the company's own website icon; anything missing can be uploaded by the superuser.

## Tech

Next.js 16 (App Router), React 19, PostgreSQL (`pg`), Apache ECharts, Tailwind CSS 4, jsPDF, ExcelJS, docx. No paid services.
