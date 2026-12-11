// First-pass thread to repo map. Source: docs/repo-inventory.md. Confirm in First Uncover.
import type { RepoMapSeed } from "./types";

export const SEED_REPO_MAP: RepoMapSeed[] = [
  { threadSlug: "lcs-research-outputs", confidence: "likely", repos: ["eratner15/levincap-research", "eratner15/levincap", "eratner15/stock-pitch-web", "eratner15/stock-pitch"] },
  { threadSlug: "levy", confidence: "high", repos: ["eratner15/levy"] },
  { threadSlug: "lcs-operations-automation", confidence: "likely", repos: ["cafecito-ai/lcs-portfolio-intel", "eratner15/portfolio-letters", "eratner15/marketing-rule-guard", "eratner15/danny-billing"] },
  { threadSlug: "fraudshield", confidence: "high", repos: ["eratner15/fraudshield-product", "eratner15/fraudshield-aml", "cafecito-ai/fraudshield-aml", "eratner15/fraudshield-demo-worker"] },
  { threadSlug: "aria", confidence: "high", repos: ["cafecito-ai/aria"] },
  { threadSlug: "interceptor", confidence: "high", repos: ["eratner15/interceptor"] },
  { threadSlug: "eviction-platform", confidence: "high", repos: ["eratner15/eviction-platform", "eratner15/lavin-eviction"] },
  { threadSlug: "foundry-ai-law", confidence: "guess", repos: ["eratner15/legal-platform"] },
  { threadSlug: "hyperlocal-hats", confidence: "high", repos: ["eratner15/hyperlocal"] },
  { threadSlug: "mahj-society", confidence: "likely", repos: ["eratner15/mahj-society", "eratner15/mahj-society-api", "eratner15/mahj-table", "eratner15/mahyami"] },
  { threadSlug: "ratlinks", confidence: "high", repos: ["eratner15/ratlinks"] },
  { threadSlug: "kdp-ads", confidence: "likely", repos: ["eratner15/gamemaster-revisions", "eratner15/gamemaster-build"] },
  { threadSlug: "nostalogic", confidence: "high", repos: ["eratner15/nostalogic"] },
  { threadSlug: "betwaggle", confidence: "likely", repos: ["eratner15/betwaggle", "eratner15/golf", "eratner15/turnberry-pro-shop"] },
  { threadSlug: "physics-course", confidence: "high", repos: ["eratner15/physics-course", "eratner15/physics"] },
  { threadSlug: "reachy-robot", confidence: "high", repos: ["eratner15/reachy-sidekick"] },
  { threadSlug: "ryans-arcade", confidence: "high", repos: ["eratner15/ryans-arcade", "eratner15/ryans-games"] },
  { threadSlug: "family-tv-block", confidence: "guess", repos: ["cafecito-ai/vhs"] },
  { threadSlug: "cafecito-client-builds", confidence: "guess", repos: ["cafecito-ai/cafecito-ai", "eratner15/cafecito-skills", "eratner15/future-cafecito"] },
];
