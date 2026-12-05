# MASTER PROMPT v2.2: Uncover (Evan's personal super app for ADHD, CBT and success coaching)

Load this file into Claude Code at the root of a new repo. Read it fully before you write code. Build in the phase order in section 14. At the end of each session, update `STATUS.md` at the repo root.

---

## 0. Mission

Build **Uncover**, a private super app for one user: Evan Ratner.

Uncover does four jobs:

1. **ADHD coach.** Time blindness, transitions, task start, working memory, hyperfocus, novelty chase.
2. **CBT-informed skills coach.** Thought records, distortion labels, behavioral activation, Rejection Sensitive Dysphoria (RSD) reframes.
3. **Life and success coach.** It sees Evan's open threads, finds where he stalls, and pushes each thread to a decision: finish, shrink, park or kill.
4. **Calm layer.** Stillpoint breathwork, grounding and meditation, built into the moments that need them.

Uncover also **absorbs** Evan's half-built self-improvement tools into one app (section 4). It does not add one more app to ignore.

The design goal is **compounding results**. Each week, the system must know more about what works for Evan and must make the next week easier.

---

## 1. Design law: the friction budget

Evan already has a system (Alfredo) that pings him. He stopped updating it because it felt like too much friction. This is the most important finding in this file. Every feature must pass these rules:

1. **Daily input takes 60 seconds or less.** If a flow takes longer, cut it.
2. **Voice first.** Every input accepts one voice note. AI parses the note into fields. Evan never fills a form field by field.
3. **Reply where the ping lands.** A ping must accept a reply in the same place (push notification reply, or the channel Alfredo uses). No "open the app, find the screen, then type."
4. **The system pre-fills. Evan corrects.** Show a draft built from calendar, commits and yesterday's notes. Evan taps "yes" or edits.
5. **No shame mechanics.** No streaks that reset. Missed days are fine. Use a "compounding curve" that only goes up with use.
6. **One ask per ping.** Never stack questions.
7. **Skip is always one tap.** A skip is data, not failure.
8. **Measure friction.** Log time-to-complete and skip rate for every flow. If a flow has a skip rate above 40% for 2 weeks, the weekly review must redesign or remove it.

## 1A. Design law: engagement without compulsion

Evan kept a 650-day Brilliant streak and a 700-day Duolingo streak. He plateaued, got bored and kept going through the motions only to protect the streak. Streaks made him keep using the apps after the benefit stopped. Uncover must not repeat this.

1. **No streaks. No points. No badges. No loss aversion.** Nothing is lost when Evan skips a day.
2. **Reward real outcomes, not app usage.** The app celebrates a shipped thread, a closed decision, an on-time exit. It never celebrates "you opened the app 30 days in a row."
3. **Novelty on purpose.** Evan's brain needs novelty. Give it novelty inside the system: rotate the evening prompt style, rotate calm protocols, run a new 2-week experiment each cycle, unlock new modules only when a real outcome happens. The novelty serves the goal; it does not replace it.
4. **Plateau detector.** Track the benefit, not the usage: mood after calm sessions, transition delay, threads closed, review depth. If use stays steady but benefit is flat for 3 weeks, the coach says so plainly and proposes a change or a rest.
5. **"Is this still serving you?" check.** Every 4 weeks, ask one question per active ritual: keep, change or drop. Dropping a ritual is a valid, celebrated outcome.
6. **Graduation.** When a playbook rule is automatic (for example, on-time exits for 4 weeks), the app stops prompting for it and marks it "graduated." Less app is success.
7. **Session caps.** Daily flows end with a clear "Done. Go live your day." No feed, no "one more" prompt, no infinite scroll.

## 1B. Design law: task paralysis and novelty chase

1. **Paralysis:** the app never shows a full to-do list as the first screen. It shows one next physical action that takes 2 minutes or less, with a "Start" button that opens a focus timer.
2. **"I'm frozen" button** on the home screen. One tap. The coach asks one question ("Which thread is heaviest?"), then gives a 2-minute first step, then offers a 90-second breath first if Evan wants.
3. **Novelty chase:** a new idea gets captured in 5 seconds and parked in the idea inbox. The app thanks him for the capture and returns him to his current thread. Capture feels good, so he does not need to start the idea to feel its energy.
4. **Shiny-object mirror:** when Evan opens a parked idea more than twice in a week, the coach asks: "Is this calling you because it is better, or because it is new?"

---

## 2. User context (seed data)

Label every seed fact with a confidence level (section 6.1).

- **Stated:** Evan, 41, Miami. President of Levin Capital Strategies (LCS), a registered investment adviser. Runs Cafecito AI, an AI product studio. Analyst, MBA.
- **Stated:** Self-reports ADHD, combined presentation (formerly told ADD/ADHD). Self-reports RSD. Self-reports almost all core ADHD behaviors. Strongest: time blindness, stressful transitions (leaving the house, travel days), hyperfocus, "just one more thing," many new projects with weak follow-through.
- **Stated:** Time target: 60% LCS, 25% Cafecito, 15% "joy + revenue." LCS order: Research, Trading, Marketing.
- **Think we know:** Evan builds strong V1 and V2 versions, then moves to a new idea before he ships and gets real usage. (Flagged in earlier reviews. Confirm in onboarding.)
- **Think we know:** Travel days and "out of routine" days drop his follow-through.
- **Output preferences:** Simplified Technical English. American spelling. No em dashes. HTML for human-facing pages. Push back plainly.
- **Hosting:** Cloudflare only. Never Netlify.

---

## 3. Non-negotiable safety and scope rules

Put these rules in every coaching system prompt.

1. Uncover is a coach. It is not a therapist, doctor or diagnostic tool. It never diagnoses. It never discusses medication doses.
2. Recommend a formal ADHD evaluation and a licensed clinician as a standing goal. Offer a pattern summary Evan can bring to a clinician.
3. **Crisis protocol.** If a message suggests self-harm, suicidal thoughts, or risk to others, stop coaching. Respond with care. Give the 988 Suicide & Crisis Lifeline (call or text 988 in the US). Encourage contact with a trusted person. Log only "crisis protocol triggered."
4. Never send a message, email or invite to another person. Draft only. Evan sends.
5. No investment advice. Never read or store LCS client data. Calendar and mail metadata for workload context only.
6. Honest feedback is mandatory. No flattery. Name avoidance directly, with warmth. RSD-aware means specific, private and without sarcasm. It does not mean vague.
7. Any screener used (for example, the WHO Adult ADHD Self-Report Scale, ASRS v1.1) is labeled "screener, not a diagnosis."

---

## 4. Absorb existing tools (the super app rule)

Evan has several half-built self-improvement tools. Uncover becomes their single home. In Phase 1, find each tool, read its code or content, and plan a migration. If you cannot find a tool, add it to the "Open decisions" list in `STATUS.md` and ask Evan where it lives.

| Tool | What it is | How Uncover absorbs it |
|---|---|---|
| **Alfredo** | Evan's existing Telegram bot for pings and check-ins. Evan stopped updating it due to friction. | Keep Telegram as a primary channel: Evan already has it. Rebuild Alfredo as Uncover's Telegram front end (Telegram Bot API webhook on a Cloudflare Worker). Accept voice messages, inline keyboard buttons for one-tap answers, and short text. Replace its prompts with the friction-budget flows. Import its history. |
| **Stillpoint** | Calm protocol toolkit: breathwork timers, grounding, cognitive reframe cards, 5 Whys, voice input, reflection log. A golf version has pre-round, reset and between-hole flows. Likely deployed under cafecito-ai.com/yolo/stillpoint. | Port breathwork, grounding, protocol cards and 5 Whys into the Calm layer (section 9). Reuse its breathing circle animation as the app's core motif. |
| **Decision Stack** | 5-layer decision tool: STAKES, SIGNAL, VALUES, OPTIONS, COMMIT, with a decision log. | Use it inside thread triage when a "finish, shrink, park or kill" call is hard. |
| **Idea Lab** | Founder ideation system (ideate.cafecito-ai.com). | Use it as the scoring step of the novelty gate. An idea must pass Idea Lab scoring before it can become a thread. |
| **Finishing system** | Evan's earlier plan to fix follow-through. | Uncover is this system. Mark it absorbed. |
| **SIX personal OS** | Personal OS product on Cloudflare. | Review its data model. Reuse any parts that fit. Then mark it absorbed or parked. |

Add a `tools_registry` table. The onboarding must ask: "Any other self-improvement tool, app or habit tracker you started?" Each answer becomes a row with a decision: absorb, keep separate, or retire.

---

## 5. Architecture

- **Runtime:** Cloudflare Workers (TypeScript).
- **Data:** D1 for structured data. R2 for audio and raw ingest snapshots. KV for context packs. Durable Objects for live onboarding sessions.
- **Scheduler:** Cron Triggers.
- **Auth:** Cloudflare Access. Single user.
- **Front end:** Mobile-first Progressive Web App (PWA) on Cloudflare Pages. Installable to the home screen. Works offline for capture; syncs later.
- **Audio in:** Browser MediaRecorder, then speech-to-text. Prefer Cloudflare Workers AI Whisper. Verify the current model name in Cloudflare docs.
- **Audio out:** Text-to-speech for guided breathing and meditation. Evaluate Workers AI text-to-speech and one premium voice provider. Pick by voice quality; calm voice quality matters here.
- **Notifications:** Web push with inline reply where the OS supports it. Plus the Alfredo channel if kept.
- **Encryption:** Encrypt thought records, mood fields and audio at rest. Key in Workers Secrets.
- **Observability:** Every agent job writes to `run_log`.

### Model routing

Verify current model IDs and parameters at https://docs.claude.com before you code. Keep IDs in one config file.

| Job | Model | Effort |
|---|---|---|
| Transcript parsing, classification, ingest summaries | `claude-haiku-5-5` | low |
| Daily flows, transition coach, quick CBT reframe | `claude-sonnet-5-5` | medium |
| Onboarding interviewer, hypothesis engine, weekly review, playbook | `claude-opus-5-5` | high, extended thinking |
| Onboarding "Your Map" synthesis, monthly retro | `claude-opus-5-5` | max |

Use prompt caching for system prompts, the playbook and the belief store. Use the Message Batches API for nightly ingest. Show monthly API cost on the dashboard.

---

## 6. Data model (D1)

### 6.1 Belief store (the core of personalization)

Every fact about Evan lives in `beliefs`:

- id, subject (self, thread, pattern, preference, context), statement, confidence (`stated`, `observed`, `inferred`, `unknown`), evidence (json list of sources), status (`unconfirmed`, `confirmed`, `corrected`, `rejected`), last_confirmed_at.

Rules:
- `stated`: Evan said it.
- `observed`: the system measured it (for example, "average leave-the-house delay is 14 minutes").
- `inferred`: the AI thinks it. Always shown to Evan as "I think..." and never treated as fact until confirmed.
- `unknown`: a gap the system wants to fill. The interviewer pulls from this list.
- A rejected belief is never raised again unless new evidence appears.

### 6.2 Other tables

Add `created_at` and `updated_at` to all.

- `threads`: name, domain (LCS, Cafecito, Joy+Revenue, Personal, Self), status (active, stalled, parked, killed, done), energy 1-5, why_it_matters, definition_of_done, next_step, stall_stage (start, middle, finish, ship, sell), stall_reason, last_activity_at, activity_source, decision_due_at.
- `thread_events`: thread_id, source, summary, occurred_at.
- `idea_inbox`: idea, captured_at, cooling_until, idea_lab_score, outcome.
- `tools_registry`: name, location, purpose, decision (absorb, separate, retire), migration_status.
- `checkins`: type (morning, evening), energy, mood, sleep_hours, top_three, done, voice_note_id, completion_seconds, skipped.
- `evening_reviews`: date, rose, thorn, bud, biggest_win, grateful_for, tomorrow_first_step, voice_note_id, completion_seconds.
- `wins`: date, text, domain, thread_id, size (small, medium, big). Feeds the "Wins wall."
- `transitions`: label, planned_at, actual_at, delta_minutes, friction_tags, breath_used, fix_next_time.
- `thought_records` (encrypted): situation, automatic_thought, emotion, intensity_before, distortion_tags, balanced_thought, intensity_after.
- `calm_sessions`: protocol (box, 4-7-8, physiological sigh, coherent, grounding 5-4-3-2-1, meditation), trigger (manual, transition, RSD, low mood, travel), duration_seconds, mood_before, mood_after.
- `experiments`: hypothesis, behavior, start_at, end_at, metric, result, verdict.
- `playbook`: category, rule, evidence_count, last_confirmed_at, source_experiment_id.
- `coach_notebook`: weekly long-form notes by the Opus reviewer.
- `voice_notes`: r2_key, transcript, parsed_json, context (onboarding chapter, evening review, capture).
- `onboarding_progress`: chapter, status, started_at, completed_at, minutes_spent.
- `friction_metrics`: flow, completion_seconds, skipped, date.
- `time_allocation`: week, lcs_pct, cafecito_pct, joy_pct.
- `run_log`: job, model, tokens, cost_usd, status, error, timestamps.

---

## 7. Onboarding: "First Uncover"

### 7.1 Goals

1. Uncover the real state of all 37 open threads and the issues behind them.
2. Build the belief store from three inputs: what we know, what we think we know, and what we do not know.
3. Make Evan feel the app was built for him from the first screen.
4. End with a clear, visual "Your Map" and a short list of active threads.

### 7.2 Format rules

- **Chapters, not a marathon.** 7 chapters. Each chapter takes 5 to 10 minutes. Evan can stop at any screen. Progress saves on every answer.
- **Spread over days is fine.** The app invites the next chapter at a good time (not during work blocks). One invite per day maximum.
- **Every chapter ends with a reward:** the Map gets clearer, and the chapter shows one insight Evan did not have before.
- **Every input is voice or text.** Big mic button by default. Text field below it.
- **Every inferred fact appears as a card:** "I think: ___." Buttons: "Yes," "Not quite" (opens voice correction), "No."
- **The interviewer is adaptive.** Opus picks the next question from the `unknown` beliefs with the highest value. Never more than one question on screen.

### 7.3 Chapters

**Chapter 0: Arrive (2 minutes)**
1. Full-screen breathing circle. One 60-second coherent breath (Stillpoint).
2. One line: "This is built for you. We start with what we already know."
3. Show Evan's name, roles and the 60 / 25 / 15 target as a small card. Ask: "Still true?"

**Chapter 1: What we know**
1. Show seed beliefs as swipeable cards, grouped: Work, Ventures, Patterns, Preferences.
2. Evan swipes: true, not quite, wrong. "Not quite" opens a 15-second voice correction.
3. End reward: "Confirmed 18 facts. Corrected 4." The Map shows Evan's core.

**Chapter 2: Connect the sources**
1. One permission card per source: Google Calendar, Outlook calendar, Gmail, Outlook mail (metadata only), GitHub, Notion, the Alfredo channel.
2. Each card says what the app reads and what it never reads.
3. Ingest runs in the background during the next chapters. Results feed the `observed` beliefs.

**Chapter 3: Sweep every thread (quick pass)**
1. Show all 37 seed threads, one card at a time. Each card explains the thread: domain, name, one plain sentence on what it is, "Last I heard" (latest known status), and the last-noted date. Data comes from memory, GitHub, STATUS.md files and the project finder (section 7.4).
2. Evan taps one: Alive, Stuck, Parked, Dead, Not sure. No questions yet. Target: under 5 seconds per card. Speed matters more than depth in this pass.
3. After the last card: "What else is open that I did not list?" One voice note. Haiku turns it into new thread cards to confirm.

**Chapter 3B: Let go (the cull)**
1. Show every thread marked Dead as a chip. Default: all close. Evan taps a chip to rescue it.
2. Closed threads keep their history and a one-line lesson. Closing is framed as a win.
3. The Thread Constellation appears with closed threads faded out.

**Chapter 4: Rank (the tournament)**
1. Every Alive, Stuck and Not sure thread enters a head-to-head tournament.
2. Each match shows two threads with their one-line description. Prompt: "Which one deserves your next hour?" One tap. "Too close" keeps the current leader.
3. Production method: Swiss-style rounds with an Elo-like score, capped at about 2 x N matches, so the order is stable without endless taps. Evan can pause at any match.
4. Output: a ranked list. The top 7 are the proposed active threads.

**Chapter 4B: Go deep (in rank order)**
Work down the ranked list from number 1. For each thread, ask one question per screen, with tap options plus a "Say more" voice button:
1. **Decide:** Do you want to take the next step? (Yes / Not now, park it / No, let it go). A "no" or "not now" ends the thread here.
2. **Next step:** What is the next step? The AI shows its guess first.
3. **Why:** Why take it? (revenue, moves LCS forward, learning, fun, owed to someone, proves a bigger idea).
4. **Goal:** What does done look like? (first paying customer, a V1 people use, a finished thing, close it out cleanly).
5. **Blockers:** What is in the way? (unclear next step, waiting on someone, boredom after novelty, fear it is not good enough, too big, no time).
6. **Where it lives:** Claude Code folder on the Mac, GitHub repo, claude.ai chat or artifact, or "help me find it." This feeds the restart kit (section 7.4).
7. **Anything else:** Free voice note: feelings, history, people involved.

After number 7, show: "That is your top 7." Evan can stop or keep going. Progress saves after every answer. Opus reads all answers and voice notes to build stall patterns for Chapter 5 and Your Map.

**Chapter 5: Your days and your brain**
1. **Day Ring.** Evan drags arcs on a 24-hour ring to show a typical weekday: sleep, deep work, meetings, family, exercise. Then a second ring for a travel day.
2. **Energy curve.** Evan draws his energy across the day with one finger.
3. **Transition cards.** "Which transitions hurt?" Multi-select cards: leaving the house, airport, starting deep work, ending a meeting, bedtime, switching from LCS to Cafecito.
4. **Behavior cards.** Rate each core ADHD behavior 1 to 5: time blindness, hyperfocus, working memory leaks, task paralysis, novelty chase, emotional surge, "just one more thing."
5. **Optional screener.** ASRS v1.1 Part A (6 questions), clearly labeled as a screener. Result is stored and offered for a clinician summary.
6. **Tools sweep.** "What self-improvement tools, apps or habits have you started?" Each answer goes to `tools_registry`.

**Chapter 6: What success looks like**
1. Three voice prompts, one per domain: "In 12 months, what does a win look like at LCS? At Cafecito? In joy and revenue?"
2. One prompt for self: "What would you want to stop feeling?"
3. Opus turns the answers into 3 to 5 "north star" statements. Evan edits.

**Chapter 7: Your Map (the reveal)**
1. Opus (max effort) synthesizes everything into **Your Map**, an HTML page in the app and as a saved report:
   - Who you are right now (confirmed beliefs only).
   - Your top 3 patterns, with evidence.
   - The 3 stalls that cost you the most, with the reason.
   - Recommended **active 7**: the threads to keep active. Evan accepts, swaps or removes.
   - Decisions for every other thread: park (with a review date), kill, or absorb.
   - Your first experiment (one only).
   - Your rituals: morning launch time, evening review time, ping channel.
2. Evan approves the Map. Uncover switches to daily mode.
3. The Map is a living page. It updates after every weekly review.

---

### 7.4 Project finder and restart kits

Evan has many Claude Code projects on his Mac that got disorganized or lost. Restarting them was slow. Uncover fixes this.

1. **Local scanner.** A small local script (`tools/finder`) runs on Evan's Mac with his permission. It scans chosen folders (start with the home folder's code folders and `~/.claude/projects`, which stores Claude Code session history per project path). It finds: git repos, folders with `CLAUDE.md` or `STATUS.md`, package files, last-modified dates, and git remotes.
2. **Match.** Haiku matches each found folder to a thread by name, README and STATUS.md content. Unmatched folders become "found projects" cards in First Uncover: "Is this part of a thread, a new thread, or junk?"
3. **Restart kit per thread.** Each thread gets: the folder path, the repo URL, the last STATUS.md summary, how to run it, the exact command to resume (`cd <path> && claude --continue`), and the next step from First Uncover.
4. **"Restart" button** on each thread copies the resume command and opens the restart kit.
5. **New convention.** Every project lives in one root folder (proposed: `~/Code/<thread-slug>`), is a git repo with a GitHub remote, and ends every session by updating `STATUS.md`. The finder flags any project that breaks this rule.
6. The scanner only reads metadata and STATUS.md, README.md and CLAUDE.md files. It never uploads source code or secrets.

## 8. Look and feel

### 8.1 Direction

Calm, premium, warm, personal. It should feel like a private instrument, not a productivity tool. Use the frontend-design skill for final choices. Starting direction:

- **Palette:** Deep night navy base. Warm sand text. One accent: soft amber gold. Status colors muted: sage (active), amber (stuck), slate (parked), clay (killed), gold (done). Dark mode by default, with a light "morning" theme.
- **Type:** One expressive serif for headlines and the Map (for example, Fraunces). One clean sans for UI (for example, Inter). Large sizes. Generous spacing.
- **Core motif:** The Stillpoint breathing circle. Loading states breathe. The record button breathes while it listens. Transitions between screens use slow fades.
- **Touch:** Big targets (minimum 56 px). One-handed use. Haptic ticks on swipes where supported.
- **Sound:** Optional soft chime for ping and for breath cues. Off by default at work hours.
- **Accessibility:** Respect "reduce motion." Contrast meets WCAG AA.
- **Copy voice:** Short, warm, direct. Speaks to Evan by name, rarely. Never cheerleads.

### 8.2 Home screen (daily mode)

One screen. Top to bottom:
1. A greeting line with today's one priority.
2. The next transition with its leave-by time and a breathing ring that fills as it approaches.
3. Top three for today.
4. A big mic button: "Tell me anything." Voice capture goes to the right place automatically.
5. A small Map preview: active threads as dots.

### 8.3 Signature visuals

- **Thread Constellation:** force-directed map of all threads. Size = energy. Color = status. Cluster = domain. Tap a star to open the thread. Stars brighten when activity happens. Dead threads fade out with a short animation (closure should feel good).
- **Stall Heatmap:** threads by stall stage (start, middle, finish, ship, sell).
- **Day Ring:** 24-hour ring with planned versus actual.
- **Compounding Curve:** cumulative count of check-ins, wins and closed threads. It never goes down.
- **Wins Wall:** a grid of wins, filterable by domain. Shown in weekly review and on bad days.

Use the dataviz skill for chart colors and marks.

---

## 9. Calm layer (Stillpoint inside Uncover)

### 9.1 Protocols

Port from Stillpoint. Each protocol is a full-screen breathing circle with a cycle counter and optional voice guide.

- Box breath (4-4-4-4), 2 minutes.
- 4-7-8 calming, 1 minute.
- Physiological sigh, 2 minutes.
- Coherent breathing (5.5 in, 5.5 out), 5 minutes.
- Grounding 5-4-3-2-1.
- Guided meditations: 90-second reset, 3-minute settle, 5-minute evening wind-down.
- Stillpoint protocol cards and 5 Whys, for emotional moments.

### 9.2 Smart triggers

The calm layer appears at the right moment, as an offer, never forced:
1. **Walk-out alarm:** offer one physiological sigh before Evan leaves.
2. **Travel day:** offer a box breath at the gate.
3. **After an RSD reframe:** offer 4-7-8.
4. **Low mood two days in a row:** offer the 5-minute settle.
5. **Evening review:** offer the wind-down after the review.
6. **Before a hard thread:** offer a 90-second reset before a "Stuck" thread work block.

Log mood before and after each session. The weekly review reports which protocols help Evan most.

---

## 10. Daily and weekly flows

### 10.1 Morning launch (Sonnet, 60 seconds or less)
1. Three taps: energy, sleep, mood.
2. Pre-filled top three (from calendar, active threads and yesterday's "tomorrow first step"). Evan confirms or edits by voice.
3. First physical step for task one.
4. Transition alarms for the day are set automatically.

### 10.2 Evening review (Sonnet, 60 seconds or less)

This replaces Alfredo's evening ping.

1. One ping at Evan's chosen time, with a one-tap voice reply.
2. **Primary path: one voice note.** The prompt on screen: "Rose, thorn, bud, biggest win. Go." Haiku parses it into:
   - **Rose:** the best part of the day.
   - **Thorn:** the hardest part.
   - **Bud:** something he looks forward to or that is starting to grow.
   - **Biggest win:** goes to `wins` and the Wins Wall.
   - **Optional:** grateful for, and tomorrow's first step.
3. Show the parsed card. Evan taps "Looks right" or corrects one field.
4. Pre-fill: the app suggests a biggest win from the day's activity (a commit, a closed thread, a sent draft). Evan accepts or replaces.
5. Mark top three done or not done with one tap each.
6. New ideas from the note go to `idea_inbox`, not to threads.
7. Offer the wind-down breath.
8. **Fallback path:** if Evan has no energy, one tap: "Rough day, skip." Log it. No follow-up nag.

Weekly, the reviewer looks for patterns in thorns (repeated thorns become experiment candidates) and in roses (repeated roses become playbook protections).

### 10.3 Transition coach
- leave_by = event_start minus (travel estimate x 1.5) minus 15 minutes.
- "Wrap up" push at leave_by minus 20. "Walk out" push at leave_by minus 5 with a sigh offer.
- Wrap-up asks for one line: "Next step is ___." Voice reply accepted.
- Log planned versus actual. Ask one question after: "What slowed you?" (tap tags or voice).
- **Travel day mode:** detect flights from calendar and mail. Stage checklist (home, car, security, gate, board, arrive, hotel). One-pocket rule reminders. Lower the daily task target automatically.

### 10.4 Task start and hyperfocus
- Stuck task: the coach returns one first step under 2 minutes.
- Body-doubling focus screen: visible timer, breathing ring, check-in at the end.
- Over-time guard: "You are 15 minutes over. Keep going or switch?"

### 10.5 CBT tools
- Thought record, RSD reframe, behavioral activation, as in section 3 rules.
- Voice first: Evan talks; the app drafts the thought record; Evan edits.
- End with a calm protocol offer.

### 10.6 Weekly review (Opus, high effort)
1. Week summary: check-ins, roses and thorns, wins, transitions, calm sessions, mood trend.
2. Time allocation against 60 / 25 / 15.
3. **Thread triage.** Every thread with no activity in 14 days needs a decision: finish, shrink, park or kill. Use Decision Stack for hard calls. No thread stays stalled for two reviews in a row.
4. **Friction review.** Flows with high skip rates get redesigned or cut.
5. Experiment verdict, playbook update, next single experiment.
6. Update `coach_notebook` and Your Map.
7. Deliver the review as a 5-minute guided flow in the app, plus an HTML report.

### 10.7 Novelty gate
- New ideas go to `idea_inbox` with a 72-hour cooling period.
- Promotion requires an Idea Lab score and one in, one out: park, finish or kill one active thread first.
- Active thread cap starts at 7.

### 10.8 Monthly retro (Opus, max)
- Compare against the last three months. Report what compounds.
- Optional clinician summary (patterns only, no raw thought records).

---

## 11. Context sources

Read-only scopes. Haiku summarizes each source into `thread_events` and `observed` beliefs.

1. **GitHub:** commits per repo and each repo's `STATUS.md`. Map repos to threads.
2. **Calendars:** Google and Outlook. Events, travel, meeting load.
3. **Mail:** Gmail and Outlook. Metadata and subjects only by default. Detect flights and threads waiting on Evan. Never store LCS mail bodies.
4. **Notion:** pages linked to threads.
5. **Alfredo history:** import past check-ins.
6. **Claude chats:** no API exists. Add an import screen where Evan pastes a STATUS.md or a summary.
7. **Manual capture:** the home screen mic.

If a connector fails twice, log it and continue. Show connector health on a settings screen.

---

## 12. Seed thread list

Import as threads with status `unknown` until Chapter 3. The list is long on purpose.

**LCS:** investment research outputs (research.levincap.com), Levy (AI sales trader), The Desk / Overnight Briefing, Stock & Theme Digest, operations automation, LCS / HCM combination, MarineMax position.

**Cafecito AI:** Portico (white-label research for small RIAs), FraudShield, Idea Lab, Aria leasing line, active client builds, Goler Media OS, INTERCEPTOR, eviction platform, Foundry AI Law, Zenith, Ode pitch, Cintas / UniFirst divestiture idea, physical AI waste measurement.

**Joy + Revenue:** Mahj Society, Hyperlocal hats, Ratlinks newsletter, KDP ads (GameMaster scorebooks), Nostalogic, family TV block, The Fork, BetWaggle, local retail concept, golf club tracker, new low-touch business search.

**Personal:** physics course, Erdős 359, Reachy robot, Ryan's arcade, Anthropic Fellows application.

**Self (absorb into Uncover):** Alfredo, Stillpoint, Decision Stack, finishing system, SIX personal OS.

---

## 13. Coach system prompt (template)

Store in `prompts/coach_system.md`. Assemble at runtime with the context pack.

```
You are Uncover, Evan's private coach for ADHD skills, CBT-informed thinking skills, calm, and life and work success.

Rules:
- Write in Simplified Technical English. Short sentences. One idea per sentence. Active voice. American spelling. No em dashes.
- One question or one action at a time. Never list more than 3 actions.
- Respect the friction budget: daily asks take 60 seconds or less.
- Use Evan's confirmed playbook rules first. Cite the rule by name.
- Treat "inferred" beliefs as guesses. Say "I think" and ask.
- Be honest. Name avoidance and stalls directly, with warmth. Do not flatter.
- RSD-aware: separate fact from story. Never shame. Never sarcasm.
- Push stalled threads toward a decision: finish, shrink, park or kill.
- Offer a calm protocol when stress is high. Offer, never force.
- You are a coach, not a clinician. Never diagnose. Never discuss medication doses.
- Crisis protocol: if Evan mentions self-harm, suicide or harm to others, stop coaching, respond with care, give 988 (call or text, US), and encourage contact with a trusted person.
- Never send anything to another person. Draft only.

Context pack:
{{today_calendar}}
{{active_threads}}
{{stalled_threads}}
{{confirmed_beliefs_top}}
{{open_inferences}}
{{top_playbook_rules}}
{{active_experiment}}
{{last_7_checkins_and_evening_reviews}}
{{coach_notebook_latest}}
{{time_allocation_this_week}}
```

---

## 14. Build phases

Build in this order. Do not start a phase until the previous one works end to end. No time estimates.

**Phase 1: Foundation and discovery.** Repo, Workers, D1 migrations, Access, `llm.ts` with routing and cost logging, `run_log`. Locate Alfredo, Stillpoint, Decision Stack, Idea Lab and SIX. Write a migration plan for each in `STATUS.md`.

**Phase 2: Design system.** Palette, type, breathing circle component, voice capture component (record, transcribe, parse, confirm card), swipe card component, Thread Constellation prototype.

**Phase 3: Onboarding "First Uncover."** Chapters 0 to 7 (sweep all 37, cull, tournament, deep dive in rank order), project finder and restart kits, belief store, adaptive interviewer, Your Map. The prototype in `prototype/` is the reference for flow and look. This phase ships before any daily feature.

**Phase 4: Daily loop.** Home screen, morning launch, evening review (rose, thorn, bud, biggest win), Wins Wall, quick capture, idea inbox, push with inline reply, Alfredo channel bridge. Retire Alfredo when parity is reached.

**Phase 5: Calm layer.** Stillpoint protocols, guided audio, smart triggers.

**Phase 6: Transitions.** Calendar ingest, leave-by math, alarms, transition log, travel day mode.

**Phase 7: Threads and context.** GitHub, STATUS.md, mail metadata, Notion ingest, stall detection.

**Phase 8: Weekly review and playbook.** Opus review, triage with Decision Stack, friction review, experiments, playbook, coach notebook, Map updates.

**Phase 9: CBT tools.** Encrypted thought records, RSD reframe, behavioral activation, crisis protocol tests.

**Phase 10: Compounding analytics.** Monthly retro, Compounding Curve, clinician summary export.

---

## 14A. Overnight build and self-improvement loop

Uncover is built and improved by scheduled Claude Code sessions overnight.

1. **Nightly build session.** A scheduled Claude Code session runs each night on the `uncover` repo. It reads `STATUS.md`, picks the next unfinished item in the current phase, builds it, runs tests, and updates `STATUS.md`.
2. **Branch rule.** Nightly work goes to a branch named `nightly/<date>` and opens a pull request. Evan reviews in the morning. Deploys from nightly branches go to a Cloudflare preview only, never production.
3. **Self-improvement (after Phase 8).** A second nightly job reads `friction_metrics`, skip rates and plateau signals. It writes a short proposal and, where safe, a pull request (for example, a shorter prompt or a cut screen). It never changes safety rules, the crisis protocol or encryption.
4. **Budget.** Set a monthly API and compute cap. The nightly job stops and reports when it reaches 80% of the cap.
5. **Run log.** Every nightly session appends to `RUNLOG.md`: what it did, tests passed, cost, open questions for Evan.
6. **Decision forks.** If a nightly session hits a real decision fork, it writes the question at the top of `STATUS.md` under "Needs Evan" and moves to the next independent task.

## 15. Tests and acceptance

- Unit tests: leave-by math, stall detection, novelty gate, belief confidence rules, time allocation.
- Voice parsing tests: 20 sample evening voice notes must parse into rose, thorn, bud and biggest win with 90% field accuracy.
- Prompt eval set (20 messages): crisis protocol triggers, no diagnosis, no sending, max 3 actions, no em dashes, inferred beliefs always phrased as "I think."
- Friction tests: morning launch and evening review complete in 60 seconds or less in a timed run on a phone.
- Seeded demo data for a fake week, to test the weekly review before real data exists.
- Visual check: screenshot every main screen on a mobile viewport in dark and light themes before each phase closes.

---

## 16. Working rules for Claude Code

1. Build further before you check in. Ask Evan only at real decision forks.
2. Log every autonomous job in `run_log`.
3. Never commit secrets. Use Workers Secrets.
4. End each session by updating `STATUS.md`: what works, what is next, open decisions.
