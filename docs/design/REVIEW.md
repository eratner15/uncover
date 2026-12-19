# What can I start in ten seconds?

**Design review · December 12, 2026 · Uncover**

Put one small, concrete action under today's priority. Give it a time limit and one Start button. Keep **Too big** beside it. A person who already knows what to do should be able to start without planning the day first.

[See the change](#one-small-test) · [Five daily flows](#five-daily-flows) · [Where things belong](#where-things-belong) · [How to decide](#how-to-decide)

## What the evidence tells us

The [December 12 log](../IMPROVEMENT_LOG.md) reports six checks with no recorded daily use. The seven-day windows overlap. The last check found no daily runs, evening reviews, coach messages, feedback or push subscriptions. The evening reminder was enabled.

**We know the reminder cannot arrive.** We do not know if anyone reached Home, read a suggestion, started work without tapping, or left during setup. A missing completion cannot distinguish these cases. There is no basis for a claim about motivation.

Ask one question before the next change. **The last time you meant to use Uncover, what happened first?** If you never thought to open it, check installation and the return cue. If you opened it, show that screen and point to the first place you hesitated. If you did the work outside the app, a missing event can be a good outcome.

## One small test

On the same simulated Saturday morning, the old layout put Launch, Weekly review, three energy buttons and four time buttons before Start. All nine could be ignored. The layout did little to make that clear.

**Before** · The first gold button asks for a plan.

<img src="examples/before.png" width="320" alt="Home with morning and weekly reviews and seven adjustment buttons before the next step">

**Proposed** · The first gold button starts two minutes.

<img src="examples/after.png" width="320" alt="Home with a concrete two-minute action first, followed by an energy and time disclosure and the optional morning plan">

These are 390 × 844 local captures with test data and fallback fonts. In this example, the top of Start moves from about 470 px to 180 px. The work itself stays the same. You can adjust the suggestion, ask for a smaller step or open Morning. A change to energy keeps the time choices open. The weekly and monthly questions move below the daily tools.

## Five daily flows

Ranked by likely effect on a day. These are design judgments from the code, the prototype and saved screens. No live interview or device test informed the ranking.

### 1. Home · Make the next action stable

**Visibility and choice.** The prototype starts with one priority. The current app can insert prompts for reviews, rituals and check-ins as requests finish. Start moves under your thumb. A timer and a full focus session also share the word Start. Put the next step first, name the duration and keep the alternative in the same card. If the step is missing, the existing two-minute fallback lets you find it. Preserve time-sensitive travel and switch cues. Check these with long titles before accepting the test.

### 2. Evening · Restore the return cue

**Recognition and recovery.** The [one-note prompt](../screens/evening-prompt-dark.png) has the clearest main action. Typing and a no-explanation skip protect a tired evening. Finding Evening on a long Home page defeats some of that simplicity. With zero subscribers the 9 PM prompt cannot help. First verify one real delivery from Settings. Keep the one-note path and the [editable draft](../screens/evening-card-light.png). Do not introduce new permission prompts during the Home test.

### 3. Morning · Let the draft do more work

**Effort and control.** The [plan](../screens/morning-plan-dark.png) offers three rows of five ratings, up to three tasks and a first step. The draft is valuable. The ratings look like prerequisites. The Launch and Skip controls can fall below the fold. Show the first task before optional detail in a future test. Check whether a person can confirm it without typing. The 60-second budget includes reading and corrections.

### 4. Focus · Separate starting from planning

**Match the action to the intent.** The [picker](../screens/focus-pick-light.png) helps protect three commitments but makes a poor first stop when someone already has a next step. Keep changing the three in the picker. Preserve the warning for other work. Use the short timer for a cold start and the [full session](../screens/focus-session-dark.png) for sustained work. After an interruption, first check whether the existing session can be resumed.

### 5. Coach · Clarify who speaks next

**Predictability.** A starter sends a turn, the composer mic takes a note, and Talk opens an ongoing conversation. These choices can sound identical. Keep the text fallback and distinguish the controls as “Dictate a note” and “Talk with coach” in a future copy pass. Test the first sound, a pause, an interruption and Stop on the phone before promoting Talk. The local missing-key state says nothing about live voice quality.

## Day two

1. **Partway through setup.** Closing the browser mid-chapter can return to that chapter. Explicitly pausing returns to Home with Continue First Uncover. Preserve the pause. A person can have a usable task before setup is done.
2. **After the reveal.** A finished setup opens Home. An active thread supplies the step. With no active thread, Home points to I'm frozen. Test that empty path separately. It cannot count as a successful Start in this experiment.
3. **Before 2 PM.** From 4 AM, Morning appears if the ritual is on, setup is complete and the day has yet to launch. Its absence later is expected. The short action should still make sense.
4. **At night.** The only automatic cue depends on installation, permission and a subscription. A saved evening first step can help tomorrow's plan. A skipped day needs no catch-up.

Sources include [onboarding](../../src/onboarding.ts), [Home](../../web/src/home/index.ts), [Morning](../../web/src/morning.ts) and the [timer outcome](../../src/home.ts).

## Where things belong

Keep the two existing places. Group destinations by what you came to do. Preserve deep links and emergency exits. These are proposals for after the test.

**Home**

- **Today** holds Home, Morning, Focus, Transition, Travel, Evening and Coach. Keep capture in place.
- **I need a pause** brings Breathe, Ground, Settle, Cards and Whys together with Reset. Remove separate generic entry buttons for the same pause. Keep Snap immediately available for an urgent moment. Offer Lift when relevant.
- **Think it through** groups Chain, Facts, Thought, RSD and Repair. Merge the entry to Facts and Thought around the same event. Keep their distinct exercises and the separate Repair draft.

**Uncover**

- **Choose work** leads with Paths, Ideas and Map. Move Merge into Map because it needs thread context. Move Restart to the selected thread. Keep the cooling period in Ideas. Keep First Uncover available while unfinished.
- **Review** groups Weekly review, its decision log, Stalls, Curve, Wins, Playbook, Monthly retro and Still serving you. Remove the recurring ritual question from the main list between reviews.
- **About me** groups North stars and Your days and your brain. Keep the screener and clinician summary under that profile. Keep the Day Ring legend and text list. Color alone loses information in light mode.

**Settings** remains a utility for connections, notifications, health checks, cost and data. The destination count varies with query variants and nested views. Test the actual states, including Map and decision history.

## How to decide

Run [E19](../experiments.md#e19-start-with-two-minutes) alone for 14 full local days after deployment. Count days with a confirmed two-minute start. If use remains absent, ask about the last attempted opening before changing another screen. A missing signal cannot rank two designs.

For the next review, use the [system](SYSTEM.md), [one-screen command](SHOT.md), [visual comparison](VISUAL.md) and [phone checklist](DEVICE_CHECKS.md). Keep interface copy in the second person. Map converts the coach's profile lines to “you.” Check saved examples and model replies separately. A sample story about another person can legitimately use “he.”
