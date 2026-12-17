# Performance timings review, 2026-12-17

This is a review of the code that records the app's timings, checked against what the live app had recorded. It covers what is collected, how to use it, what can mislead, and what to add.

The data is thin. It holds 23 page views from one afternoon (14:46 to 16:19 UTC) on one version, `787e5b037`. That is enough to show that a fault exists, not enough to rank pages. The new page usable time is not in this data, because the live app does not run it yet.

## What has been fixed since

The review below describes the code as it was. These are done, in the same branch:

- **Phone pictures.** Safari's engine writes a lazy picture's timing as its load starts and never corrects it. The app now times those pictures by their load event, and the server finds the matching request. The split between network and server stays unknown for them.
- **Slow visits** are counted beside every median, as the share that never became usable or ready.
- **Ready** can't come before usable, and its quiet period restarts after the browser was busy.
- **Returning to the app** is a view of its own.
- **Medians** average the middle two visits, and the charts show the 95th percentile too.
- **A page is sent** when the app goes to the background.
- **Event streams** no longer count as running requests.
- **Loads after ready** are marked.
- **Waits inside a page** are recorded: switching tab, opening a picture, redrawing a preview and automatic saves.
- **Dashboards:** "How pages feel", "Where a page's time goes", "What to speed up next" and "By version", with phone and desktop apart.

Everything else listed below is still open.

## Summary

The server's timings are sound. The browser's need care, and the phone's need fixing first.

1. **Phone picture times are wrong.** 126 pictures are recorded as 0 to 1 ms. The server spent 1.3 s on each on average.
2. **"Page ready" leaves out slow visits.** The chart skipped 3 of the 5 visits to Listings.
3. **"Page ready" can stop early.** One Orders reload is recorded as 0.25 s while its pictures loaded until about 4.2 s.
4. **Returning to the app is not measured.** On an iPhone that may be the most common way to open it.
5. **The charts hide how few visits they rest on.**

The same data already points at two things to speed up, under [What it shows already](#what-it-shows-already).

## What is collected

Everything goes to `.cache/telemetry/telemetry.db` in the workspace, stays 30 days and never leaves this computer.

| Recorded | One row per | What it holds | What it answers |
|---|---|---|---|
| Page views | Page opened | Usable time (new), ready time, whether it finished, whether it was in the background, bytes, number of loads | Which pages feel slow, and did a change help |
| Resources | Call, picture or script the browser loaded | Time queued, waiting and downloading | Is the delay the server, the network or the browser's limit of six requests at once |
| Requests | Request the server answered | Route, duration, status, bytes, how many ran at once | Which routes cost the most |
| Work | Step inside a request, plan, deploy or timed job | Etsy and Printify calls, renders, thumbnails, deploy stages | Why a request was slow |
| Interactions | Press that took over about 100 ms to show | Page, button, duration | Which buttons feel sluggish |

A view id ties a page to its requests, and a trace id ties a request to the work inside it. So you can start at a slow page and follow it down to the Etsy call or render behind it. No order numbers, buyer details or file names are recorded.

### Page usable, the new measurement

**Usable** runs from opening a page until its main content is painted: the list, the editor or the order. **Ready** runs until the last call or visible picture finishes.

| Usable | Ready | What to do |
|---|---|---|
| Slow | Slow | Speed up the call the page's content waits for |
| Fast | Slow | Pictures or side data are slow. Less urgent |
| Fast | Fast, but it feels slow | Look at presses and at waits inside the page |

It has four limits.

- A list kept in memory counts as usable at once, even while a newer copy loads.
- A page that fails to load has no usable time. Neither does one you left first. Count those visits as well as reading the median.
- Opening a listing's Deploy link starts a run and then moves on. That wait belongs to no page.
- On the deploy review page, usable means the run is on screen. The plan itself may still be running.

## What can mislead

### Fix first

**Phone pictures look instant.** Safari gave no response time, size or trace id for 126 listing and template pictures. The collector saved them as 0 to 1 ms with impossible phases, such as a wait of -5,991 ms. The server's own log shows those pictures averaging 1.3 s, the slowest 3.9 s. I have not found why Safari does this. Two effects follow.

- Those 126 server requests belong to no page, so 169 s of phone work is missing when you open a page's trace.
- Another 2 rows with broken phases reach the "What the browser waited for" chart. They raise the average phone download of a mockup preview from 13.8 s to 23.8 s.

*Fix:* when the response time is missing, save the phases as unknown. Give pictures a view id in their address, or match them by time, so they join their page.

**Slow visits are dropped.** The ready charts keep only visits that finished and stayed in front. If you give up or switch tabs because a page is slow, the visit disappears. The chart lost a Listings visit that showed no list for about 9.5 s.

*Fix:* show the number of visits, and the share that never became usable, beside every median.

**Ready can stop early.** A page is called ready after half a second with no loads finishing. If the browser is busy for that half second, the check fires as soon as it is free, before the page has asked for its data. The Orders reload above was busy for 543 ms. One listing page was recorded as ready in 10 ms, and asked for its first preview 1.1 s later.

*Fix:* don't call a page ready before it is usable, and restart the quiet period after a long task.

**Returning to the app is invisible.** When the app comes back to the front it loads its data again, but no page view starts. Those loads join the old view. One Orders view has a reload 34 minutes after it opened.

*Fix:* record a "resume" view, timed until the fresh data is on screen.

### Fix when convenient

| Problem | Effect | Evidence | Fix |
|---|---|---|---|
| Pages that poll every half second never go quiet | Listings opened during a plan or deploy of every listing can't count as ready, so the chart leaves it out | Code only | Ignore polls when deciding ready |
| Background refreshes count towards ready | A list already on screen still "loads" for 4 s | Phone Listings, 4.2 s | Read usable instead |
| Using a page counts as loading it | A Listings view was given up at 30 s because you had opened a gallery in it | Phone Listings, 30.1 s | Stop at the first press |
| Server time is added up across requests that overlap | Thumbnails add up to 287 s but kept the server busy for 46 s | Work rows | Chart busy time too, and record processor time |
| "Median" takes the lower of two middle values | Two visits of 4.2 s and 5.4 s show 4.2 s, not 4.8 s | Chart query | Average the middle two |
| The guide's 95th percentile leaves out the slowest visit below 21 visits | The worst case is hidden when data is thin | Guide's query | Show the maximum below 21 visits |
| Press breakdown reads the wrong event | All 5 slow presses show 0 ms of processing, so you can't see whose code was slow | Interaction rows | Add up every event of the press |
| Only slow presses are recorded | You can't say what share of presses is slow | By design | Count all presses per page |
| Long tasks read 0 in a browser that can't report them | All 11 phone views show 0, which looks like no blocking | Page views | Save unknown |
| Version is the server's, not the page's | A tab or phone app left open across an update counts old code as new | Code only | Record the page's own version |
| Closing the phone app can lose the current page | A view that hasn't finished is sent only when the page is left, which iOS may skip | Code only | Send what is known when the app is hidden |
| Event streams count as running requests | "Running at once" reads too high | Code only | Leave streams out |
| Polls and later presses share a page's rows | A page's trace runs for as long as it stays open | One view has 7 backup checks | Mark loads made after usable |
| Phone and desktop are mixed by default | One slow phone visit moves the shared median | Charts default to All | Split by device |

### Checked and fine

- Recording costs about 30 microseconds a request, by the measurement in ADR-0076, and the server dropped no events.
- The phone's clock and the server's agree to within 0.1 s in these views, so a trace lines up.
- Time spent sending a response barely inflates the server's figures. The worst case was 0.4 s.
- Deploy previews drawn on several threads stay tied to their run.

## What it shows already

These come from server timings, so the browser faults above don't affect them.

**Thumbnails are half of all request time.** The server redraws each design thumbnail from the full-size file every time a page shows it. It drew 265 in this sample at 1.1 s each, 49% of all request time added up. A Listings visit asks for dozens, and they compete with the list itself. Keeping the small copies on disk looks like the cheapest large win, and would help Listings most on the phone.

**The listings list took 4.8 s on average, over 12 requests.**

| Step | Average |
|---|---|
| Checking every listing for problems | 2.0 s |
| Reading every listing's files | 1.3 s |
| Asking Etsy for states | 0.6 s, but 2.6 s in the 3 requests where its copy had expired |
| Everything else | 0.9 s |

The 118 listings rarely change between visits, so the first two could be kept until a file changes.

## What to add

### Measurements

In the order I would add them.

1. **Resume time**, as above.
2. **Waits inside a page:** switching an editor tab, opening a gallery picture, redrawing a preview after an edit, and saving. An `interaction` ends at the next paint, so it misses the wait for the result.
3. **Fresh time:** when the newest data replaces what was in memory. With usable it separates "I saw something" from "I saw the truth".
4. **Processor time beside elapsed time** for renders and thumbnails. It tells slow work from work waiting its turn.
5. **Cold or warm:** whether the page had its data in memory. Listings is a different page in each case.
6. **Failed loads**, so a page that broke isn't mistaken for one you left.

### Dashboards

| Dashboard | Shows | Needs |
|---|---|---|
| How pages feel | Usable median, slowest visit, number of visits and share never usable, per page, phone and desktop apart | Only the new usable time |
| Did my change help | One page before and after a version, with counts, and a warning under 20 visits | Only the new usable time |
| Where a page's time goes | Server, network, queue and browser time for one page's main call | The phone picture fix |
| What to speed up next | Routes by busy time, and by time people spent waiting on them | Busy time, loads marked as before or after usable |
| Etsy and Printify | Call times, retries and waits for the rate limit | Nothing new |
| Timed jobs | Jobs that overlap slow pages | Nothing new |

## Suggested order

1. Put page usable live and collect about a week of normal use.
2. Fix the four "Fix first" problems. Until then, read phone picture times from the server.
3. Build "How pages feel".
4. Then change the app, thumbnails first and the listings list second, and compare usable before and after.

Thumbnails don't have to wait for steps 2 and 3. Their cost is measured on the server.
