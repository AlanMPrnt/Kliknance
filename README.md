# Kliknance

A personal expense tracker in Argentine Spanish. Record a purchase, see where the money went, and drill down by day or category. All entries stay in a SQLite file on the computer running the app.

## Run locally

Requires Node.js 24 or newer. No package installation, credentials or external services are needed.

```sh
git clone https://github.com/AlanMPrnt/Kliknance.git
cd Kliknance
node server.js
```

On Windows, double-click **Kliknance.cmd** in the project folder to start the same server. Open [Kliknance](http://127.0.0.1:4317/) in your browser. Keep the terminal open while using the app and press Ctrl+C to stop it.

Try the [interactive example](http://127.0.0.1:4317/?demo) while the server is running. It uses a separate, in-memory collection of fictional expenses. Reloading the example discards edits.

## Using the tracker

- Enter a positive amount in ARS, a description, a category, a payment method and a date. Both `1.234,56` and `1234.56` work. A single dot before three digits is a thousands separator.
- Select a row to edit or delete it. Use the arrows or the month name to change periods.
- The summary always shows the full month. The daily average divides the total by elapsed calendar days for the current month and by the month length otherwise.
- Choose a day or category to narrow the list. Search ignores accents and capitalization. CSV exports include the visible results with full amounts, even when display privacy is enabled.
- The sun and moon switch themes. The eye masks amounts on the overview. Display preferences stay in browser storage.

## Monthly spending tools

- **Presupuesto** lets you set an optional ARS limit for each month or reuse the previous month's limit. The remaining amount is divided by the days left, including today, and rounded down to cents. Going over the limit shows the excess without blocking new entries. Removing a limit leaves expenses untouched.
- **Actividad** switches between daily totals and cumulative spending. Select a bar to see that day's entries or pick an empty day to add one. Filters apply to the list and CSV export. The chart and budget always cover the selected month.
- **Nuevo gasto** offers the last three distinct descriptions as shortcuts. You can also open any entry and choose **Repetir gasto** to prepare a copy dated today. Review the details before saving. **Guardar y cargar otro** keeps the date for the next entry.
- Press **N** to add an expense or **/** to search from the overview.

When upgrading from 0.1, restart the server and reload the page. Startup adds a budgets table to the existing database without rewriting expense records.

## Bills, subscriptions and installments

Open **Pagos** or [try the payment demo](http://127.0.0.1:4317/?demo#pagos). When upgrading, restart the server and reload the page. Startup adds the plan and payment tables while keeping your existing expenses and budgets.

- Choose **Programar pago** to schedule a monthly or annual expense or subscription. For a purchase in 2–120 monthly installments, enter the full price including interest. The preview shows how extra cents are distributed across the first installments and when the last one falls due.
- The first due date sets the day of the month. If that day is missing, the payment falls on the last day of the month and returns to its original day when possible.
- **Vencimientos** separates pending and paid items by due month. The six-month forecast only includes unpaid items. Select a month to view it, or open a marked day in **Calendario**.
- Choose **Registrar** to record a payment manually. Spending and budgets count it on the actual payment date. Scheduling alone never changes spending. Kliknance never moves money.
- **Mis planes** lets you edit or remove a schedule. After a payment, its schedule and any installment total are locked. Deleting the linked expense reopens its due date. Removing the plan clears pending items and keeps all recorded expenses.

## Compare spending

Open **Comparar** or [try the demo with four months of expenses](http://127.0.0.1:4317/?demo#comparar). The month in the landscape is the primary month. Choose the preceding month or any earlier month with records from the dropdown.

- **Mismos días** compares the current month through today with the same date range in the reference month. If the reference month is shorter, both periods stop on its last day. The landscape keeps showing the entire selected month.
- **Mes completo** includes every recorded expense in each month, including future entries. Completed months always use this option.
- Move over the chart or focus it and press the arrow keys to inspect cumulative totals. The solid line represents the selected month. The dashed line represents the reference month.
- Differences use nominal ARS and subtract the reference amount from the selected amount. A positive difference means spending rose. No change is calculated if a period has no records.
- Expand a category to inspect or edit its expenses. The comparison CSV contains category totals, date ranges and differences, without individual transaction titles.

## Data and privacy

The server only listens on `127.0.0.1:4317`. This is a single-user app with no login or encryption. Use it on a trusted computer. Do not expose it through a public proxy. Avoid concurrent edits in multiple tabs.

The database is created at `data/kliknance.sqlite` on first start. Keep the database, backups and exported CSV files out of version control. Moving to a fresh clone does not transfer your data.

### Back up local data

Double-click **Respaldo.cmd** on Windows or run the following command from the project folder with Node.js 24. Kliknance can stay open.

```sh
node backup.js
```

The command prints the path to a verified `kliknance.sqlite` file. Each run creates a separate folder with a UTC timestamp under `Kliknance-respaldos` in your home directory. To choose another destination, run `node backup.js "/path/to/private folder"`. Use a private folder outside the repository. Copies are unencrypted and remain until you remove them. Keep a copy on another device to protect against disk failure.

The snapshot includes committed data across all months, including expenses, budgets, plans and payment links. It excludes unsaved forms, browser preferences and demo data. SQLite integrity and foreign key checks run before the file receives its final name.

### Restore a backup

1. Stop Kliknance and close any other connection to the database.
2. Move the current `data` directory to a private location outside the repository so you can recover it later. Keep any SQLite sidecar files with it.
3. Create a fresh `data` directory in the project and copy the verified file into it as `data/kliknance.sqlite`. Keep the original backup.
4. Restart Kliknance and check your latest expenses and payments. Restoring replaces the active data set with the snapshot.

## Development

```sh
node --test
```

The server uses Node's built-in HTTP and SQLite modules. The browser loads native JavaScript modules and renders the landscape on canvas. Amounts are stored as integer cents and dates as local calendar dates. The integration tests use isolated temporary databases.

Version 0.4 tracks expenses, scheduled payments and optional spending limits in ARS only. There is no income ledger, bank connection, account sync or analytics service.
