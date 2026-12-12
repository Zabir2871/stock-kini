Stock Kini import templates (Superuser -> Companies & data -> Import from other sources)

companies.csv  One row per security. Only "symbol" is required; empty cells keep the current value.
               industry must be a DSE sector name (Bank, Cement, Financial Institutions, Telecommunication ...).
               Industries imported here are locked and never overwritten by DSE syncs.
dividends.csv  symbol and record_date are required, plus cash_pct (percent of face value) or cash_per_share,
               and/or stock_pct. Dates may be 19.03.2026 or 2026-03-19. Applies to every account.
prices.csv     Day-end prices. date, symbol and close are required. ycp = previous close.
indices.csv    Daily DSEX / DSES / DS30 values.

The numbers in the templates are examples only; replace them with real data from your source.
