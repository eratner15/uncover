// Reset flow content (pause and break a spiral). Shared by the Worker and the web app.
// Copy rules: Simplified Technical English, honest, no cheerleading (MASTER_PROMPT.md section 3).

export const SPIRALS = [
  { id: "too_many", label: "Too many things", line: "Your mind is holding every thread at once. You only need the next one." },
  { id: "reaction", label: "Someone's reaction", line: "Rejection hits you hard. The feeling is real. The story you tell about it may not be." },
  { id: "behind", label: "I am behind", line: "Behind is a feeling, not a measurement. Name one thing you moved this week." },
  { id: "cant_start", label: "I can't start", line: "Starting is the hard part for your brain. Two minutes is enough to count." },
  { id: "body", label: "Tired or hungry", line: "Your body asks first. Fix that, then decide anything." },
  { id: "other", label: "Something else", line: "You do not need to know why. You stopped. That is the step." },
] as const;

export const BODY_ACTIONS = [
  { id: "stretch", label: "Stand and stretch" },
  { id: "water", label: "Drink a glass of water" },
  { id: "window", label: "Look out a window" },
  { id: "walk", label: "Walk to another room" },
  { id: "cold_water", label: "Cold water on your face" },
] as const;

export const NEXT = ["focus", "rest", "home"] as const;
export const BODY_SECONDS = 60;
export const REST_MINUTES = 10;
export const LOUDNESS = [
  { value: 1, label: "Quiet" },
  { value: 2, label: "Some noise" },
  { value: 3, label: "Loud" },
  { value: 4, label: "Very loud" },
  { value: 5, label: "Spinning" },
] as const;

export type SpiralId = (typeof SPIRALS)[number]["id"];
export type BodyId = (typeof BODY_ACTIONS)[number]["id"] | "skipped";
