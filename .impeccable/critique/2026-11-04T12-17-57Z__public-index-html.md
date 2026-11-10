---
target: overall user experience for manager, drivers, dispatcher and customer
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 5
target_identity: "file:C:\\Users\\rosal\\AppData\\Local\\Claude-Data\\claude_pzs8sxrjxfjjc\\scratch-workspaces\\eb5ea129-1333-4476-89fd-e0c22756e493\\bf928310-7302-497a-9430-22387aec1d42\\scratch-2026-11-04-4c4c60\\public\\index.html"
target_fingerprint: "sha256:2c9ca8019e603f374dae3d035e34174a19fdf26513ac8f6f18027cb086cda824"
target_path: "C:\\Users\\rosal\\AppData\\Local\\Claude-Data\\claude_pzs8sxrjxfjjc\\scratch-workspaces\\eb5ea129-1333-4476-89fd-e0c22756e493\\bf928310-7302-497a-9430-22387aec1d42\\scratch-2026-11-04-4c4c60\\public\\index.html"
timestamp: 2026-11-04T12-17-57Z
slug: public-index-html
---
# Waterbonia: user experience review, all four roles

Method: dual-agent (A: independent design review from screenshots and code; B: detector and browser measurements).
State reviewed: before this round of changes. The score has not been re-run since.

## Design health

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of status | 3 | Strong headlines; the tracking map showed the destination, not the driver |
| 2 | Match with real world | 3 | Gallon drawings are great; "run" and "truck" were not |
| 3 | User control | 2 | "Next" reordered the route with no confirmation |
| 4 | Consistency | 3 | Call became a button labelled with the customer's name |
| 5 | Error prevention | 3 | Address confirmation was pre-ticked |
| 6 | Recognition over recall | 3 | Failed orders hid why they failed |
| 7 | Flexibility | 2 | Repeat order stopped short; none for phone orders |
| 8 | Minimalism | 2 | Door screen; tracking repeated itself as History |
| 9 | Error recovery | 3 | Customer's next step was buried |
| 10 | Help | 2 | Inline hints only |
| | Total | 26/40 | Acceptable |

## Verdict by role
Customer: okay, long rather than hard. Driver: My stops easy, At the door overwhelming. Dispatcher: okay. Manager: easy.

## Priority issues
- [P1] Driver at the door: built for arriving, not being there. Hand over below the fold, Delivered 1.7 screens down, map and repeated address. Fixed.
- [P1] Address confirmation pre-ticked, so scrolling past re-verified the address. Fixed.
- [P1] Customer reorder needed a scroll through the whole form; Place order 2.4 screens down. Fixed.
- [P1] "Next" on later stops rewrote the route, one bump from the main action. Fixed.
- [P1] Dispatcher: failed deliveries looked like any other row and hid the reason. Fixed.
- [P2] Customer tracking: History repeated the tracker; a map implied live tracking. Fixed.
- [P2] Tap targets, contrast and skipped heading levels from the measurements. Fixed.

## Deterministic scan
0 detector findings. Overlay not run because the Content Security Policy only allows scripts from the app itself.

## Not done
English only: no Tagalog option. No user testing with real people yet.
