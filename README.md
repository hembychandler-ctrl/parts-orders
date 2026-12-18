# Parts Orders (desktop app)

Tracks special-order parts for the shop. Replaces the old Google Sheet.

Customer data is **not** in this repository. It lives only on each computer in
`%APPDATA%\parts-orders\parts-orders.json`, with a daily backup in the `backups` folder next to it (30 kept).

## Layout
- `main.js`: the launcher. On every open it checks this repo's latest GitHub release. If there's a newer version, it downloads `app-bundle.json`, saves it in `%APPDATA%\parts-orders\updates\<version>`, and runs it. If it's offline, it runs the newest copy it already has.
- `core/`: the app itself (window, data storage, screens). Updates replace only this part.

## Pages
Today (to-do list), Open orders (list + order panel), Customers, Dashboard (year / quarter / month), All orders, Settings.

## Shipping an update
1. Bump `version` in `package.json` (for example 1.1.0 to 1.2.0).
2. `npm test`, then `npm run bundle`, which writes `dist/app-bundle.json`.
3. Create a GitHub release tagged `v<version>` and attach `dist/app-bundle.json`.
   Every computer picks it up the next time the app opens.

## Developing
    npm install
    npm start
    npm test   # needs the private seed data (not in this repo)
