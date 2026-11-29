# Waterbonia

A web-based water delivery and container inventory management system, built from the project proposal
*Waterbonia: A Web-Based Water Delivery and Container Inventory Management System* (SBIT-2D, 2026-2027).
The study's setting is AQUAGAB Water Refilling Station.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000. The first run builds a brand-new station in `data/waterbonia.db`, which takes a
few seconds. It has the logins below, a price list, opening stock and the drivers on duty, and **no orders at
all**: the first order placed is WB-00001. Sign in by typing a username and password.

| Role | Username | Password |
| --- | --- | --- |
| Customer | `christien` | `waterbonia-demo` |
| Driver | `ryan` (also `nathan`, `kasther`) | `waterbonia-demo` |
| Admin | `manager` | `waterbonia-demo` |

**To start again from nothing**, for example before a presentation, stop the server (Ctrl+C), then:

```bash
npm run seed
```

This replaces the database with a new empty station. The database it replaced is kept beside it as
`data/waterbonia.db.before-rebuild`, so nothing is lost by a rebuild. The drivers work a weekly pattern that
repeats for ever: Ryan Monday and Tuesday, Nathan Wednesday and Thursday, Kasther Friday and Saturday. Nobody works
Sunday.

To try the reports with ten weeks of past orders instead, run `npm run seed:history`. Dispatch decisions depend
on the time of day, so that data looks best when built during delivery hours.

Run the automated tests:

```bash
npm test
```

## Built to be easy for the manager

The manager has five places to go, with Settings set apart:

| Where | The question it answers |
| --- | --- |
| **Today** | What needs me? A to-do list where each line has one action, then the trucks and how the day is going. |
| **Orders** | Three tabs in the order an order moves: To confirm, To send out, On the road. |
| **Customers** | Who are they and is their address right? A list, or everyone on the map. |
| **Gallons** | Where are my containers, and what needs refilling? Stock history stays closed until opened. |
| **Reports** | How are we doing? Deliveries, Problems, Gallons, Sales. |
| **Settings** | Prices, Team, Driver schedule, Station and rules. |

Nothing was removed. Detail that is rarely needed sits one click further in.

## What each person sees first

| Person | First screen | Main action |
| --- | --- | --- |
| **Returning customer** | Their usual order, with day and time | **Order this**, one tap. The full form is under "Order something different". |
| **New customer** | The order form | **Place order**, in a bar that stays above the thumb |
| **Driver** | The next stop: where, what to look for, what to hand over | **I am at the door**, then **Delivered**, which stays on screen |
| **Admin, order desk** | Orders grouped by the job: failed, address to check, ready | One kind of button per group. Failure reasons show in the list. |
| **Manager** | A to-do list of what needs them | One button per line |

## How it answers the proposal

### The problems named in the rationale

| Problem in the study | What the system does |
| --- | --- |
| Wrong type of water sent (round instead of slim with tap) | Round and slim have different drawn shapes and their own colours on every screen, from the order form to the driver's phone. The driver must tick that the gallon types match before a delivery can be saved. Customers can report a wrong type, and it is counted in the reports. |
| Incorrect addresses and unverified landmarks | An order **cannot be confirmed** until its address is verified. A landmark is required on every address. Changing where an address is cancels its verification. |
| Drivers finding the way by trial and error | The driver sees the landmark, a Call button, a Directions button and a route map. A failed "could not find it" sends the address back to the admin, so the next driver does not lose time on it too. The driver can pin the gate on the map and add a better landmark at the door. |
| Wasted time and fuel | Orders are grouped by area of the barangay and delivery time, and stops are put in nearest-next order from the station. |
| Managers cannot monitor drivers | The Today screen shows every driver out as a row of stops, updating live. Every order keeps a dated history of who did what. |
| Difficult to keep track of gallons | Every container movement is written to a ledger: station, delivery, customer and back. The "Where the gallons are" table reads from it. |
| Gallons reconciled by hand at the end of the day | The driver counts what came back at the end of each trip. Any difference from what the ledger expects is written off, logged, and sent to the manager as a problem. |

### The specific objectives

| Objective | Feature | Where |
| --- | --- | --- |
| 1. Order management: gallon type, quantity, delivery details | Order form with gallon type, quantity, new containers, address, day, time and note. Customers order online; the admin takes phone orders. Prices are saved with the order, and a double tap cannot create two orders. | Customer: Order water. Staff: Orders, Take phone order |
| 2. Customer address and location management | Saved addresses with landmark, contact and map pin. Verified, Not checked yet and Reported wrong statuses. A verification step where the admin reads the details back to the customer. | Customer: Addresses. Staff: Customers, Check address |
| 3. Delivery assignment and tracking | Assign orders to a driver, with vehicle capacity checks. Status runs from New to Delivered or Failed. Customers see the status and how many stops are before theirs, without reloading. | Staff: Orders, To send out. Driver: My stops. Customer: My orders. Manager: Today |
| 4. Reports on orders, deliveries and inventory | Delivery success, on-time rate, by driver, recurring errors by type, address, street and area, gallon movement, count mismatches, sales and unpaid orders. Compared with the previous period, printable, and exportable to CSV. | Manager: Reports |

### The significance section

| Who | What they get |
| --- | --- |
| Employees and drivers | Clear stop lists with verified addresses and landmarks, in driving order. A driver schedule. |
| Manager | Monitoring from dispatch to completion, gallon inventory, and reports on recurring errors. |
| Business | Fewer failed trips, and a record of what each failure cost. |
| Customers | Easy ordering, real-time status, prices and printable payment receipts. |

### The related studies

**Aram (2024)** evaluated quantity-based batching and schedule-based dispatching, and found combining them
reduces cost. The To send out tab on the Orders screen does exactly this. A batch is **Ready** once it holds enough gallons
(default 12), **Send now** once it reaches its send-by time (default 2 hours before the delivery time ends)
however small it is, and **Wait for more orders** (`hold` in the code) until then. The manager sets both numbers in Settings, under Station and rules. The logic
is in [server/dispatch.js](server/dispatch.js).

**Akinruwa and Kalu (2025)** stress speed, dependability and responsiveness in last-mile delivery. The
on-time rate, delivery success rate and live status are the system's measures of those three.

## The delivery flow

1. A customer orders online, or the admin takes a phone order.
2. The admin verifies the address if needed, then confirms the order.
3. Dispatch groups confirmed orders and says which should leave now. The admin assigns them to a driver. Only a driver on duty that day can be picked. Duty is a weekly pattern set once under Settings, Driver schedule (Every week), and any single date can still be switched On or Off there. A driver with an open trip cannot be taken off duty for that day.
4. The driver checks the load against the list and starts the trip. Filled gallons move out for delivery in the ledger.
5. At each stop the driver records gallons delivered, empties collected and payment, or marks it as failed with a reason.
6. At the end of the trip the driver counts what came back. Differences go to the manager.
7. The customer gets a receipt, and it all flows into the reports.

## The service area: Barangay Nagkaisang Nayon

The app serves one barangay: Nagkaisang Nayon, Novaliches, Quezon City 1125.

- **Maps stay inside it.** Every map opens on the barangay with its boundary outlined and the outside dimmed. It cannot be dragged away or zoomed out past the barangay.
- **Pins must be inside it.** A customer or the admin who pins outside is refused, and the server checks this too. A driver's GPS reading just outside the line is ignored, so it can never stop a delivery that really happened.
- **Addresses are street-level.** Barangay and city are filled in by the system. The customer gives a house, block or lot number and picks one of the barangay's 209 real streets. Choosing a street highlights it on the map. If that house number is already on OpenStreetMap, the pin drops there by itself. Choosing a known place as the landmark moves the map to it.
- **A missing street still works.** If a street is not on the list, the customer can type it and pin their gate. An address with neither a listed street nor a pin inside the barangay is refused.
- **An address with no pin yet** is shown as its whole street, and is routed by the middle of that street until someone pins the gate.
- **Four delivery areas.** Dispatch can't batch by barangay any more, so it batches by Northeast, Northwest, Southeast and Southwest area. Reports break problems down by area and by street. The Customers screen shows every saved address on one map, under Map.

The boundary, streets, landmarks and house numbers are saved in [public/geo/service-area.json](public/geo/service-area.json), so the app does not query OpenStreetMap for them while running. To refresh them, or to serve a different barangay, change `RELATION` in [scripts/build-geo.mjs](scripts/build-geo.mjs) and run:

```bash
node scripts/build-geo.mjs
```

Map data © OpenStreetMap contributors, under the [Open Database License](https://www.openstreetmap.org/copyright).

## Summary for the defense: strengths and weaknesses

This section was written after reading all the code. The numbers are for the current version. The technical limits are listed in more detail under [Known limits](#known-limits); this section is the short version for the panel.

### What it is, in short

- A web system for one refilling station, AQUA GAB, with three roles: **Customer** (orders, tracks, gets a receipt), **Driver** (a stop list in driving order, with the landmark, a map and a phone button) and **Admin** (confirms orders, checks addresses, sends out drivers, watches gallon stock, reads reports).
- About 8,200 lines in total: the server about 2,600, the screens about 3,600, the styles about 1,100 and the tests about 780. It has 58 API routes, 52 automated tests (all pass) and four dependencies (Express, Leaflet and two fonts). There is no build step and no framework.
- Every problem named in the study has a feature that answers it (see [How it answers the proposal](#how-it-answers-the-proposal)).

### Strengths

1. **Every problem and objective in the proposal is covered by something that works.** Wrong gallon type, unverified addresses, trial-and-error navigation, no monitoring and hand-counted gallons each have a matching feature, and each was seen working in the browser.
2. **The rules are enforced by the server, so the screen cannot bypass them.** An unverified address cannot be confirmed, a driver must tick that the gallon types match, an off-duty driver cannot be assigned, a driver with an open trip cannot be taken off duty that day, and a double tap cannot create two orders. All of these are covered by tests.
3. **The gallons are accounted for.** Every container move is written to a ledger (station, delivery, customer and back). The driver counts what came back at the end of a trip, and any difference is logged and sent to the admin as a problem.
4. **Security is stronger than a typical class project.** Passwords are salted scrypt hashes, sign-in attempts are rate limited, sessions use HttpOnly cookies, there is a content-security policy and a cross-site request check, and every route checks the user's role and ownership.
5. **It follows the related study.** Dispatch uses a minimum batch size plus a send-by deadline, as in Aram (2024). The logic is in [server/dispatch.js](server/dispatch.js) and is tested on its own.
6. **It is built for the real barangay.** Real streets, a boundary that the app enforces on every map and address, four delivery areas, and AQUA GAB's own price list.
7. **Easy for non-technical people.** Phone-first customer and driver screens, a one-tap repeat order, a to-do list for the admin, plain wording, and one consistent look across all three roles.
8. **Simple to run and to present.** One command to start, no database server to install (SQLite is a single file), and `npm run seed` resets it to an empty station in seconds.

### Weaknesses and limits, and what to say about them

| Limit | Why it matters | What to say, or the next step |
| --- | --- | --- |
| **No notifications.** Customers see status only when they open the page. | A customer is not told when the driver is on the way. | Status updates live on screen. SMS or push is the first future addition. |
| **No online payment.** Payment is recorded as cash, or as a GCash reference the driver types in. | Money is not checked automatically. | Matches how the station is paid today. A payment service is future work. |
| **Customers see status, not a moving truck.** | No live map for the customer. | Customers see the status and how many stops are before theirs. The driver has a guide map. |
| **Not proven with real use.** All customers, drivers and orders are demo data. | No real customer has used it. | Prices and the station are real; delivery windows and dispatch thresholds are assumptions to confirm with AQUA GAB. A pilot is the next step. |
| **One server, one database file, one admin.** | If the computer fails, the system is down. There is no automatic backup. | Fine for one station. A backup schedule and hosting are needed before real use. |
| **Sign-in limits and live updates live in memory.** | They reset when the server restarts and would not work across several servers. | Acceptable for one station. |
| **Uses Node's built-in SQLite, which is still marked experimental.** | Needs Node 22.13 or newer, and prints a warning on start. | Chosen to avoid installing a database server. Moving to a full database is possible later. |
| **Maps need internet**, and the free OpenStreetMap server is meant for demos. "Use my location" needs HTTPS or localhost. | Maps are blank without a connection. | Pins still show on a blank background. A real deployment needs a paid or self-hosted map provider. |
| **Testing is partial.** The 52 tests cover the rules through the API. There are no automated tests of the screens, no test on real phones, no load test and no continuous integration. | Screen bugs would be found by people, not by tests. | The screens were checked by hand in the browser at laptop and phone sizes. |
| **The code has rough edges.** All business rules sit in one 1,238-line file (`server/services.js`), the time zone (UTC+8) is built in, the app is English only, and some older styles remain in `app.css`. | Harder to maintain and to adapt to another place. | Works for this station. Splitting the file is a cleanup, not a fix. |
| **Receipts are delivery records**, not BIR official receipts. | Not usable for tax. | Stated on the receipt. |

### Questions the panel is likely to ask

- **"Is it tested with real customers?"** No. The data is demo data, and the logic is tested with 52 automated tests. A pilot at AQUA GAB is the next step.
- **"What if a driver goes to the wrong address or delivers the wrong gallon?"** The driver must tick that the gallon types match before saving, a failed "could not find it" sends the address back to the admin, and customers can report a wrong type, which is counted in the reports.
- **"How do you know the gallon counts are right?"** Every move is in the ledger, and the end-of-trip count is compared with what the ledger expects. Differences are logged and shown to the admin.
- **"What if the internet goes down?"** The app itself runs on a local network. Only the map pictures need internet, and pins still show.
- **"Is it secure?"** Passwords are hashed, sign-in is rate limited, sessions are HttpOnly cookies, and every route checks the role. It has not had an outside security review.
- **"What would you add next?"** SMS notifications, online payment (GCash), a live truck map for customers, automatic backups and a pilot with real customers.

### Before the defense

1. Stop the app, run `npm run seed`, then start it with `npm start`. The data starts empty, which is the intended "brand-new website".
2. Check the internet connection (the maps need it).
3. Make sure a driver is on duty on the day you present. The weekly pattern has nobody on Sunday, so on a Sunday, mark one driver On for that date under Settings, Driver schedule.
4. Rehearse the flow: customer orders, admin confirms, admin assigns a driver, driver delivers, then the reports.
5. Copy the `data/` folder as a backup if you have created data you want to keep.
6. Change or hide the shared demo password if the repository is public.

## How it is built

- **Server:** Node.js and Express. [server/services.js](server/services.js) holds the business rules, and [server/app.js](server/app.js) decides who may call what.
- **Database:** SQLite, through Node's built-in `node:sqlite`, stored in `data/waterbonia.db`. The schema is in [server/db.js](server/db.js). Money is stored as whole centavos.
- **Screens:** plain JavaScript modules with no build step, in [public/js/pages](public/js/pages). Maps use Leaflet with OpenStreetMap.
- **Live updates:** Server-Sent Events. The server only says "something changed", and each page refetches through the normal checked routes.
- **Security:** salted scrypt passwords, hashed session tokens in HttpOnly cookies, sign-in rate limiting, role and ownership checks on every route, escaped output, and a Content Security Policy.
- **Accounts:** failed sign-ins are limited per connection, per account and per pair of the two. A password set by the manager (a new team member, or a reset) must be replaced at the next sign-in before anything else opens. The manager can reset a customer's forgotten password or switch their login off from the Customers page.
- **No sign-in buttons.** Every login is typed. The starting password is the same for all five accounts and is written in this file, so **never put real customer information into this database** until the passwords are changed (Change password, or the manager's Team page).

## Things to replace with real information

The prices, items, station address and phone numbers are AQUA GAB's own, from its price list. All other demo data is made up: every customer, driver, house number and sales figure. The streets are real, but nobody in the demo lives on them. These in particular are
**assumptions, not facts from the study**, so confirm them with AQUAGAB:

| Assumption | Where to change it |
| --- | --- |
| The pin for #28 Pasacola St. is approximate. It sits beside #33 Pasacola Road, the closest house number on the map | Manager: Settings, Station and rules |
| A slim gallon takes the Big cap when filled, and a round gallon takes the Round gallon cap | `FILL_CAP` in [server/services.js](server/services.js) |
| Smaller refills (10, 8, 7, 6 liters) go in the customer's own container, so no stock count is kept | `track` in [server/seed.js](server/seed.js) |
| A "Gallon without refill" sale does not take a gallon off the empties count, since the sheet does not say which type | [server/seed.js](server/seed.js) |
| Delivery times: 8 AM to 12 NN and 1 PM to 5 PM | `WINDOWS` in [server/lib.js](server/lib.js) |
| A group leaves at 12 gallons, or 2 hours before the end | Manager: Settings, Station and rules |
| Drivers and vehicles | Demo data in [server/seed.js](server/seed.js), or Manager: Settings, Team |
| The boundary is OpenStreetMap's, drawn by volunteers. Check it against the barangay's official map | [scripts/build-geo.mjs](scripts/build-geo.mjs) |
| The four delivery areas are an even split by number of streets, not official divisions | `zoneOf` in [server/geo.js](server/geo.js) |
| Cash or GCash on delivery | [server/services.js](server/services.js) |

## Known limits

- **Few house numbers are mapped.** OpenStreetMap has about 40 for this barangay, so most exact locations will come from customers and drivers pinning gates. Some street names also appear in two separate places, and both are highlighted.
- **One admin runs the station.** The owner confirmed that the admin and the dispatcher are the same person, so there is no dispatcher account: the admin (the `manager` login) takes and confirms orders, sends out drivers, and sets prices. A dispatcher login left in an older database is switched off when the app starts.
- **The driver's guide map** draws the way to the current stop along the barangay's own streets, starting from the driver's live position, which the phone asks to share when the trip screen opens. Until the phone has a position, the way starts from the stop the driver just finished, and from the station only for the first stop of a trip. It is worked out on the phone, so the position is never sent anywhere. It knows street shapes only: no one-way rules, traffic or closed roads, and a few streets that do not join the main network cannot be routed. The Google Maps button is there for spoken turn-by-turn directions. Live location needs a secure (https) link or localhost; a plain http address on Wi-Fi will not get it.
- **Route order is by straight-line distance,** not actual roads or traffic. It is a reasonable first stop order that the admin or driver can change.
- **Live status, not live GPS.** Customers see status and stops ahead, not a moving truck on a map.
- **No online payment.** Payments are recorded when collected, and GCash is a reference number the driver types in.
- **Receipts are delivery records,** not BIR-registered official receipts.
- **Map images need internet.** Everything else works on a local network, and pins still show on a blank background. The public OpenStreetMap server is fine for a demo, but its [usage policy](https://operations.osmfoundation.org/policies/tiles/) means a real deployment should use a paid or self-hosted tile provider. Change the address in `baseMap` in [public/js/ui.js](public/js/ui.js) and the `img-src` rule in [server/app.js](server/app.js).
- **"Use my location" needs HTTPS** on any address other than localhost.

## Running it for real

Set `NODE_ENV=production` and `WB_ADMIN_PASSWORD` (12 or more characters). This starts with no demo data or
demo accounts, turns off the demo buttons, and creates one account named `manager`. Serve it behind HTTPS.
Back up the `data/` folder.
