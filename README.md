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

- **Presupuesto** lets you set an optional ARS limit for each month or reuse the previous month's limit. Available funds equal the monthly limit less recorded expenses and unpaid bills due that month. The daily allowance divides a positive remainder by the days left, including today, rounded down to cents. Going over the limit shows the excess without blocking new entries. Removing a limit leaves expenses untouched.
- **Actividad** switches between daily totals and cumulative spending. Select a bar to see that day's entries or pick an empty day to add one. Filters apply to the list and CSV export. The chart and budget always cover the selected month.
- **Nuevo gasto** offers the last three distinct descriptions as shortcuts. You can also open any entry and choose **Repetir gasto** to prepare a copy dated today. Review the details before saving. **Guardar y cargar otro** keeps the date for the next entry.
- Press **N** to add an expense or **/** to search from the overview.

When upgrading from 0.1, restart the server and reload the page. Startup adds a budgets table to the existing database without rewriting expense records.

## Category budgets

Open **Categorías** or [try the example](http://127.0.0.1:4317/?demo#categorias). Choose **Definir límites** or **Editar límites** to set a monthly cap for any of the nine categories. Leave a field empty to remove its cap. You can copy the previous month's limits and adjust them before saving. Each category limit works independently of the overall monthly budget.

- Solid bars show posted spending. Stripes show unpaid amounts due that month. Categories over their limit appear first. Expand a category to see its upcoming bills and latest expenses.
- When entering an expense or recording a payment, the preview shows how much would remain in the category and month. Editing replaces the original amount. Use **Registrar pago** on a scheduled item to clear its pending amount.
- A bill due in a previous month stays there until recorded. The expense counts toward the month you actually paid it. Amounts shown as available are budget estimates, not bank balances.

Restart the server and refresh the page after upgrading. Startup adds a category limits table without rewriting existing data.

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

The database is created at `data/kliknance.sqlite` on first start. Stop the server and copy this file somewhere private to back it up. To restore, stop the server, save a copy of the current file and replace it with the backup. Keep the database and exported CSV files out of version control. Moving to a fresh clone does not transfer your data.

## Development

```sh
node --test
```

The server uses Node's built-in HTTP and SQLite modules. The browser loads native JavaScript modules and renders the landscape on canvas. Amounts are stored as integer cents and dates as local calendar dates. The integration tests use isolated temporary databases.

Version 0.5 tracks expenses, scheduled payments and optional spending limits in ARS only. There is no income ledger, bank connection, account sync or analytics service.
