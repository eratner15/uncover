// Seed threads. Source: prototype/Main.dc.html (37 cards) and MASTER_PROMPT.md section 12.
// Status is "unknown" until First Uncover Chapter 3. Dates are "last noted" from the planning session.
import type { ThreadSeed } from "./types";

export const SEED_THREADS: ThreadSeed[] = [
  {
    "slug": "lcs-research-outputs",
    "name": "LCS research outputs",
    "domain": "LCS",
    "lastNotedAt": "2026-11-29",
    "description": "Pitches, notes, infographics and the research portal at research.levincap.com.",
    "lastHeard": "An active output stream.",
    "nextStep": "pick the next note to publish"
  },
  {
    "slug": "levy",
    "name": "Levy",
    "domain": "LCS",
    "lastNotedAt": "2026-10-28",
    "description": "An AI buy-side sales trader for LCS. It has a voice layer and reads research notes from Outlook.",
    "lastHeard": "Voice layer and note ingestion were in progress.",
    "nextStep": "run one live test with the trading desk"
  },
  {
    "slug": "the-desk",
    "name": "The Desk",
    "domain": "LCS",
    "lastNotedAt": "2026-11-02",
    "description": "The daily overnight briefing system for John.",
    "lastHeard": "Running as The Desk / Overnight Briefing.",
    "nextStep": "check one week of briefings for quality"
  },
  {
    "slug": "stock-theme-digest",
    "name": "Stock & Theme Digest",
    "domain": "LCS",
    "lastNotedAt": "2026-11-23",
    "description": "A scheduled morning research digest that feeds the morning meetings.",
    "lastHeard": "Timing and content were being tuned.",
    "nextStep": "review one week of digests"
  },
  {
    "slug": "lcs-operations-automation",
    "name": "LCS operations automation",
    "domain": "LCS",
    "lastNotedAt": "2026-10-09",
    "description": "Automation for billing, client letters, earnings research and portfolio intelligence.",
    "lastHeard": "Several automations in progress.",
    "nextStep": "pick the one automation to finish first"
  },
  {
    "slug": "lcs-hcm-combination",
    "name": "LCS / HCM combination",
    "domain": "LCS",
    "lastNotedAt": "2026-08-19",
    "description": "Deal structure for a combination of LCS and Hilton Capital Management.",
    "lastHeard": "Term sheet drafts were under review.",
    "nextStep": "list the open term sheet points"
  },
  {
    "slug": "marinemax-position",
    "name": "MarineMax position",
    "domain": "LCS",
    "lastNotedAt": "2026-08-14",
    "description": "The LCS activist position in MarineMax (HZO): strategic review and takeout.",
    "lastHeard": "A Blackstone / Safe Harbor takeout was the live path.",
    "nextStep": "write the current status in one paragraph"
  },
  {
    "slug": "portico",
    "name": "Portico",
    "domain": "Cafecito",
    "lastNotedAt": "2026-11-02",
    "description": "A white-label monthly research service for small RIAs. They put their name on research you produce.",
    "lastHeard": "You called it Cafecito’s strongest near-term path to recurring revenue.",
    "nextStep": "ship one sample report to a target RIA"
  },
  {
    "slug": "fraudshield",
    "name": "FraudShield",
    "domain": "Cafecito",
    "lastNotedAt": "2026-10-01",
    "description": "Detects fraud when a vendor asks to change its bank details for payment.",
    "lastHeard": "Big Cart was the first design-partner target.",
    "nextStep": "book a call with the design partner"
  },
  {
    "slug": "idea-lab",
    "name": "Idea Lab",
    "domain": "Cafecito",
    "lastNotedAt": "2026-10-27",
    "description": "Your founder ideation system, app plus skill, at ideate.cafecito-ai.com.",
    "lastHeard": "Deploying. First used with Alberto.",
    "nextStep": "run one more founder session"
  },
  {
    "slug": "aria",
    "name": "Aria",
    "domain": "Cafecito",
    "lastNotedAt": "2026-12-03",
    "description": "A live AI leasing phone line. It uses Entrata for live pricing.",
    "lastHeard": "Live, and updated this week.",
    "nextStep": "review last week’s calls"
  },
  {
    "slug": "cafecito-client-builds",
    "name": "Cafecito client builds",
    "domain": "Cafecito",
    "lastNotedAt": "2026-10-31",
    "description": "Active client builds and their contacts.",
    "lastHeard": "Several builds open.",
    "nextStep": "list each client’s next deliverable"
  },
  {
    "slug": "goler-media-os",
    "name": "Goler Media OS",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-19",
    "description": "An AI agency platform built for Dave Goler.",
    "lastHeard": "Built for a client.",
    "nextStep": "confirm what Dave still needs"
  },
  {
    "slug": "interceptor",
    "name": "INTERCEPTOR",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-19",
    "description": "A Florida personal-injury lead generation pipeline.",
    "lastHeard": "A Cafecito build.",
    "nextStep": "decide if it has a buyer"
  },
  {
    "slug": "eviction-platform",
    "name": "Eviction platform",
    "domain": "Cafecito",
    "lastNotedAt": "2026-07-15",
    "description": "Florida eviction case management: counties, pricing, design partners.",
    "lastHeard": "Gated on legal counsel.",
    "nextStep": "decide if the counsel gate is worth clearing"
  },
  {
    "slug": "foundry-ai-law",
    "name": "Foundry AI Law",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-19",
    "description": "A legal platform with a Florida attorney partner.",
    "lastHeard": "Dormant. A quarterly review was due around October.",
    "nextStep": "do the quarterly review"
  },
  {
    "slug": "zenith",
    "name": "Zenith",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-05",
    "description": "A working capital finance firm. A prospective Cafecito client.",
    "lastHeard": "Proposal and advisory path in play.",
    "nextStep": "check if the proposal got a reply"
  },
  {
    "slug": "ode-pitch",
    "name": "Ode pitch",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-19",
    "description": "A pitch for Ode with Anthropic to acquire Cafecito AI as its Miami office.",
    "lastHeard": "Talks with the CEO and his chief of staff.",
    "nextStep": "draft a short update"
  },
  {
    "slug": "cintas-unifirst-assets",
    "name": "Cintas / UniFirst assets",
    "domain": "Cafecito",
    "lastNotedAt": "2026-10-06",
    "description": "An idea to bid on Miami-area assets divested in the Cintas / UniFirst merger.",
    "lastHeard": "Tied to the earlier Cafecito pitch to Cintas.",
    "nextStep": "check if the divestiture list is public"
  },
  {
    "slug": "physical-ai-for-waste",
    "name": "Physical AI for waste",
    "domain": "Cafecito",
    "lastNotedAt": "2026-10-27",
    "description": "Sensors plus measurement AI to cut waste, aimed at government-funded markets.",
    "lastHeard": "Idea stage.",
    "nextStep": "name one first customer type"
  },
  {
    "slug": "miami-smb-websites",
    "name": "Miami SMB websites",
    "domain": "Cafecito",
    "lastNotedAt": "2026-08-19",
    "description": "Eyal’s business: websites for small Miami storefronts with no web presence.",
    "lastHeard": "Eyal leads it.",
    "nextStep": "ask Eyal for his numbers"
  },
  {
    "slug": "mahj-society",
    "name": "Mahj Society",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-10-28",
    "description": "An American Mah Jongg apparel and accessory brand. A site plus an Etsy shop.",
    "lastHeard": "Fulfillment partners and price floors were set.",
    "nextStep": "review last month’s Etsy sales"
  },
  {
    "slug": "hyperlocal-hats",
    "name": "Hyperlocal hats",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-10-28",
    "description": "Miami neighborhood hats. AI designs, Printful fulfillment, WhatsApp and Instagram ads.",
    "lastHeard": "Renamed from Subcity Series. Ads were next.",
    "nextStep": "run one small WhatsApp ad test"
  },
  {
    "slug": "ratlinks",
    "name": "Ratlinks",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-12-01",
    "description": "Your Substack newsletter and its sister publication, Smile & Nod.",
    "lastHeard": "Active this week.",
    "nextStep": "schedule the next issue"
  },
  {
    "slug": "kdp-ads",
    "name": "KDP ads",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-11-24",
    "description": "Amazon ads for your Kindle Direct Publishing titles, like the GameMaster scorebooks.",
    "lastHeard": "Break-even economics under review.",
    "nextStep": "check ad spend against break-even"
  },
  {
    "slug": "nostalogic",
    "name": "Nostalogic",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-08-19",
    "description": "Scores dormant TV and film properties on how likely a nostalgia revival is.",
    "lastHeard": "In August you moved it from dormant to “finalize.”",
    "nextStep": "write the finalize checklist"
  },
  {
    "slug": "family-tv-block",
    "name": "Family TV block",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-09-23",
    "description": "Revive the TGIF / SNICK-style family sitcom block as a product and brand.",
    "lastHeard": "Concept plus ratlinks.com/tv.",
    "nextStep": "write the one-page concept"
  },
  {
    "slug": "the-fork",
    "name": "The Fork",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-10-31",
    "description": "An interactive thought experiment on AI’s next 18 months.",
    "lastHeard": "Video and audio versions were planned.",
    "nextStep": "record the audio version"
  },
  {
    "slug": "betwaggle",
    "name": "BetWaggle",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-07-15",
    "description": "A golf scoring product and pro-shop scorecards.",
    "lastHeard": "No recent activity noted.",
    "nextStep": "decide: keep or park"
  },
  {
    "slug": "local-retail-concept",
    "name": "Local retail concept",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-11-12",
    "description": "Lease a small space in Aventura. Build a concept that scales to 5 locations.",
    "lastHeard": "You shared the concept with Jaime.",
    "nextStep": "visit the space"
  },
  {
    "slug": "golf-club-tracker",
    "name": "Golf club tracker",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-10-21",
    "description": "An Arccos-style tracker from white-label grip-end tags.",
    "lastHeard": "Exploring hardware.",
    "nextStep": "order one sample tag"
  },
  {
    "slug": "new-venture-search",
    "name": "New venture search",
    "domain": "Joy+Revenue",
    "lastNotedAt": "2026-11-10",
    "description": "A search for a new, mostly agent-run business.",
    "lastHeard": "Target and time limits were set.",
    "nextStep": "score the top 3 ideas"
  },
  {
    "slug": "physics-course",
    "name": "Physics course",
    "domain": "Personal",
    "lastNotedAt": "2026-10-28",
    "description": "Your physics self-study, plus a course site at physics.cafecito-ai.com.",
    "lastHeard": "The course site build was in progress.",
    "nextStep": "finish the next lesson page"
  },
  {
    "slug": "erdos-359",
    "name": "Erdős 359",
    "domain": "Personal",
    "lastNotedAt": "2026-11-30",
    "description": "An effort to prove part (i) of Erdős Problem 359 with iterated AI runs.",
    "lastHeard": "Runs in progress.",
    "nextStep": "run the next iteration"
  },
  {
    "slug": "reachy-robot",
    "name": "Reachy robot",
    "domain": "Personal",
    "lastNotedAt": "2026-11-12",
    "description": "A Reachy Mini robot body for an AI brain you already built. A home sidekick.",
    "lastHeard": "The brain is mostly done. The body and use case are open.",
    "nextStep": "pick the sidekick use case"
  },
  {
    "slug": "ryans-arcade",
    "name": "Ryan’s arcade",
    "domain": "Personal",
    "lastNotedAt": "2026-08-19",
    "description": "A game arcade site you build for your son.",
    "lastHeard": "Built for Ryan.",
    "nextStep": "ask Ryan which game is next"
  },
  {
    "slug": "anthropic-fellows",
    "name": "Anthropic Fellows",
    "domain": "Personal",
    "lastNotedAt": "2026-09-12",
    "description": "Your application to the Anthropic Fellows Program, Economics & Policy.",
    "lastHeard": "Application and writing sample.",
    "nextStep": "check the application status"
  }
];
