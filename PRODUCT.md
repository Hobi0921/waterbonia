# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Three roles use one app. Customers: households and small businesses in Barangay Nagkaisang Nayon, Novaliches, who order refills, mostly on a phone. Drivers: station staff on a tricycle or van, working through stops on a phone, often one-handed at a gate. Admin: one person, the owner/dispatcher of AQUA GAB Water Refilling Station, at a laptop, who takes phone orders, verifies addresses, sends out drivers, watches gallon stock and reads reports. The app is also presented at a school defense (SBIT-2D, Quezon City University) to a panel who will see all three roles.

## Product Purpose
Waterbonia is a water delivery and container inventory system for one refilling station. It replaces handwritten logbooks. It prevents the wrong gallon type being sent, verifies addresses and landmarks, lets the admin assign and monitor deliveries from dispatch to completion, and keeps every container accounted for. Success: fewer failed trips, accurate gallon counts, and an order a customer can place in a few taps.

## Positioning
Built around one barangay and one station's real price list and streets, with the round and slim gallon types distinguished on every screen. A generic delivery app would not model returnable containers, address verification or street-level batching.

## Operating Context
Customers and drivers use phones; the admin uses a laptop. Delivery windows are 8 AM to 12 NN and 1 PM to 5 PM. Payment is cash or GCash on delivery. Live status updates without reloading. Maps need internet. Demo mode on the presenter's laptop, no real customer data.

## Capabilities and Constraints
- All current functions stay: ordering, saved addresses, order tracking, receipts, driver trip and stop screens with count at trip end, admin Today, Orders (To confirm, To send out, On the road), Customers, Gallons, Reports, Settings, driver schedule.
- Routes, data and server behavior are unchanged; the redesign is the interface.
- English only. Plain, short wording.
- Plain JavaScript modules, no build step, Leaflet maps. Keep it that way.
- Terms: Round gallon and Slim with faucet are fixed product names. "Admin" is the manager login.

## Brand Commitments
Name: Waterbonia. Station: AQUA GAB Water Refilling Station. The drop mark in `public/icon.svg` and the two gallon drawings stay as product assets.

## Evidence on Hand
Station prices and contacts are real; all customers, drivers and sales figures are demo data and must not be presented as real. No testimonials or customer counts exist; do not invent any.

## Product Principles
1. One obvious next action per screen.
2. A wrong gallon type or wrong address must be hard to do and easy to see.
3. Phone first for customers and drivers; laptop first for the admin.
4. Say what happened and what to do next, in plain words.
5. Detail that is rarely needed sits one step further in.

## Accessibility & Inclusion
Readable outdoors on a phone; touch targets at least 44px; gallon types never distinguished by color alone; keyboard operable; respects reduced motion.
