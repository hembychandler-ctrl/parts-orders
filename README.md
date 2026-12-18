# Coordination Hub (desktop app, formerly Parts Orders)

Home base for the pool & spa coordinator: special-order parts, a Today to-do list, weather (National Weather Service), dashboard.

Customer data is **not** in this repository. It lives only on each computer in
`%APPDATA%\parts-orders\parts-orders.json`, with a daily backup in the `backups` folder next to it (30 kept).

## Layout
- `main.js`: the launcher. On every open it reads `release/version.json` from this repo. If it's newer, it downloads `release/app-bundle.json`, saves it in `%APPDATA%\parts-orders\updates\<version>`, and runs it. If it's offline, it runs the newest copy it already has.
- `core/`: the app itself (window, data storage, screens). Updates replace only this part.

## Pages
Today (to-do list), Weather, Open orders (list + order panel), Customers, Dashboard (year / quarter / month), All orders, Settings.

## Shipping an update
1. Bump `version` in `package.json` (for example 1.1.0 to 1.2.0).
2. `npm test`, then `npm run bundle`, which writes `release/version.json` and `release/app-bundle.json`.
3. Commit and push to `main`. Every computer picks it up the next time the app opens (GitHub can take a few minutes to serve the new files).

## Developing
    npm install
    npm start
    npm test   # needs the private seed data (not in this repo)
