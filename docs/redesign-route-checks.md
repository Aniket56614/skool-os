# Editorial redesign HTTP checks

2026-10-24. These are HTTP and server-rendered markup checks, not browser interaction checks. No forms were submitted and no protected data was accessed.

| Route | HTTP | Final path |
| --- | --- | --- |
| `/` | 200 | `/` |
| `/login` | 200 | `/login` |
| `/request-trial` | 200 | `/request-trial` |
| `/request-trial?type=demo` | 200 | `/request-trial?type=demo` |
| `/forgot-password` | 200 | `/forgot-password` |
| `/terms` | 200 | `/terms` |
| `/privacy` | 200 | `/privacy` |
| `/sitemap` | 200 | `/sitemap` |
| `/dashboard` | 200 | `/login?next=%2Fdashboard` |
| `/attendance/students` | 200 | `/login?next=%2Fattendance%2Fstudents` |
| `/fees` | 200 | `/login?next=%2Ffees` |

Passed: all landing fragment targets exist; five native school-day disclosures are present; the type-led hero and separate product reveal are rendered; the previous split hero is absent; referenced public Demo School image assets exist; light/dark/system cookies render the expected attribute and an invalid cookie falls back to system.

Unverified: native disclosure behavior in each browser, responsive layout geometry, tab/menu keyboard focus, actual user-session workflows and performance. Computer Use was stopped by the user with Escape.
