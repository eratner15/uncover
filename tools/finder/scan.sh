#!/usr/bin/env bash
# Uncover project finder (MASTER_PROMPT.md section 7.4). Read-only.
#
# What it reads: folder names, git remotes, last-modified dates, and the
# presence of STATUS.md, CLAUDE.md and README.md. It does not read source
# code. It does not read or print secrets. It does not upload anything.
#
# Windows: run in WSL or Git Bash. Windows folders are under /mnt/c/Users/<you>/ in WSL.
# Usage (from the uncover repo root):
#   bash tools/finder/scan.sh                 # default roots
#   bash tools/finder/scan.sh ~/Code ~/Work   # your own roots
# Output: docs/local-projects.md

set -u

OUT="${OUT:-docs/local-projects.md}"
DEPTH="${DEPTH:-4}"

if [ "$#" -gt 0 ]; then
  ROOTS=("$@")
else
  ROOTS=()
  for d in "$HOME/Code" "$HOME/code" "$HOME/Projects" "$HOME/projects" \
           "$HOME/Developer" "$HOME/dev" "$HOME/src" "$HOME/repos" \
           "$HOME/GitHub" "$HOME/Documents/GitHub" "$HOME/Sites" \
           "$HOME/Desktop" "$HOME/Documents"; do
    [ -d "$d" ] && ROOTS+=("$d")
  done
fi

# Date of a file mtime (epoch) as YYYY-MM-DD. Works on macOS and Linux.
fmt_date() {
  date -r "$1" +%F 2>/dev/null || date -d "@$1" +%F 2>/dev/null || echo "?"
}
if stat -c %Y / >/dev/null 2>&1; then
  mtime() { stat -c %Y "$1" 2>/dev/null || echo 0; }   # GNU (Linux)
else
  mtime() { stat -f %m "$1" 2>/dev/null || echo 0; }   # BSD (macOS)
fi

# Newest mtime of files near the top of the project, skipping heavy folders.
last_modified() {
  local d="$1" newest=0 t f
  while IFS= read -r -d '' f; do
    t=$(mtime "$f")
    [ "$t" -gt "$newest" ] && newest=$t
  done < <(find "$d" -maxdepth 2 \( -name node_modules -o -name .git -o -name .venv \
             -o -name dist -o -name build -o -name .wrangler \) -prune -o -type f -print0 2>/dev/null)
  [ "$newest" -eq 0 ] && newest=$(mtime "$d")
  fmt_date "$newest"
}

# Git remote with any user:token@ part removed.
git_remote() {
  local r
  r=$(git -C "$1" config --get remote.origin.url 2>/dev/null) || { echo "none"; return; }
  echo "$r" | sed -E 's#://[^@/]+@#://#'
}

# Map a folder name or remote to a thread in docs/repo-inventory.md.
match_thread() {
  local s
  s=$(echo "$1" | tr '[:upper:]' '[:lower:]')
  case "$s" in
    *alfredo*|*telegram*)                       echo "Alfredo (absorb)";;
    *uncover*)                                  echo "Uncover (this app)";;
    *levincap-research*|*stock-pitch*|*etf-research*) echo "LCS research outputs";;
    *levy*)                                     echo "Levy";;
    *portfolio-intel*|*portfolio-letters*|*marketing-rule*|*danny-billing*|*billing*) echo "LCS operations automation";;
    *desk*|*overnight*brief*)                   echo "The Desk / Overnight Briefing";;
    *digest*)                                   echo "Stock & Theme Digest";;
    *portico*)                                  echo "Portico";;
    *fraudshield*)                              echo "FraudShield";;
    *aria*)                                     echo "Aria leasing line";;
    *interceptor*)                              echo "INTERCEPTOR";;
    *eviction*)                                 echo "Eviction platform";;
    *forge-law*|*legal-platform*|*foundry*)     echo "Foundry AI Law";;
    *goler*)                                    echo "Goler Media OS";;
    *zenith*)                                   echo "Zenith";;
    *ode*pitch*)                                echo "Ode pitch";;
    *cintas*|*unifirst*)                        echo "Cintas / UniFirst divestiture";;
    *physical*ai*|*waste*)                      echo "Physical AI waste measurement";;
    *ideate*|*idea-lab*|*idealab*)              echo "Idea Lab";;
    *hyperlocal*)                               echo "Hyperlocal hats";;
    *mahj*|*mahyami*)                           echo "Mahj Society";;
    *ratlinks*)                                 echo "Ratlinks newsletter";;
    *gamemaster*|*kdp*)                         echo "KDP ads / GameMaster";;
    *nostal*)                                   echo "Nostalogic";;
    *vhs*|*streetlights-tv*)                    echo "Family TV block";;
    *fork*)                                     echo "The Fork";;
    *betwaggle*|*turnberry*)                    echo "BetWaggle";;
    *golf*)                                     echo "Golf club tracker";;
    *physics*)                                  echo "Physics course";;
    *erdos*)                                    echo "Erdos 359";;
    *reachy*)                                   echo "Reachy robot";;
    *ryans*|*ryan-s*)                           echo "Ryan's arcade";;
    *fellows*)                                  echo "Anthropic Fellows application";;
    *stillpoint*)                               echo "Stillpoint (absorb)";;
    *decision-stack*)                           echo "Decision Stack (absorb)";;
    *simple-six*|*six-os*)                      echo "SIX personal OS (absorb)";;
    *taste-matrix*)                             echo "Taste Matrix";;
    *nightly*|*codex-night*|*nightline*)        echo "Overnight automation";;
    *cafecito*)                                 echo "Cafecito site / skills";;
    *)                                          echo "unmatched";;
  esac
}

yn() { [ -e "$1" ] && echo "yes" || echo "no"; }
esc() { echo "$1" | sed 's/|/\\|/g'; }

# ---------------------------------------------------------------- collect
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

for root in "${ROOTS[@]}"; do
  find "$root" -maxdepth "$DEPTH" \
    \( -name node_modules -o -name .venv -o -name Library -o -name dist -o -name build \) -prune -o \
    \( -name .git -o -name CLAUDE.md -o -name STATUS.md -o -name package.json -o -name wrangler.toml \
       -o -name wrangler.jsonc -o -name pyproject.toml \) -print 2>/dev/null
done | while IFS= read -r hit; do dirname "$hit"; done | sort -u > "$TMP/dirs"

# Keep only top-level projects (drop folders inside another found project).
prev=""
while IFS= read -r d; do
  if [ -n "$prev" ] && [ "${d#"$prev"/}" != "$d" ]; then continue; fi
  echo "$d"; prev="$d"
done < "$TMP/dirs" > "$TMP/projects"

# ---------------------------------------------------------------- write
mkdir -p "$(dirname "$OUT")"
{
  echo "# Local projects (project finder scan)"
  echo
  echo "Generated by \`tools/finder/scan.sh\` on $(date +%F) on host \`$(hostname -s)\`."
  echo "Read-only scan. Metadata only. No source code and no secrets were read."
  echo
  echo "Roots scanned (depth $DEPTH):"
  for r in "${ROOTS[@]}"; do echo "- \`${r/#$HOME/~}\`"; done
  echo
  echo "## Project folders"
  echo
  echo "| Path | Git remote | Last modified | STATUS.md | CLAUDE.md | README.md | Thread match |"
  echo "|---|---|---|---|---|---|---|"
  while IFS= read -r d; do
    remote=$(git_remote "$d")
    thread=$(match_thread "$(basename "$d") $remote")
    echo "| \`$(esc "${d/#$HOME/~}")\` | $(esc "$remote") | $(last_modified "$d") | $(yn "$d/STATUS.md") | $(yn "$d/CLAUDE.md") | $(yn "$d/README.md") | $thread |"
  done < "$TMP/projects"
  echo
  echo "## Claude Code session history (~/.claude/projects)"
  echo
  echo "Each folder name encodes the project path (slashes become dashes). Only names and dates are read. Transcripts are not opened."
  echo
  echo "| History folder | Last session | Sessions | Thread match |"
  echo "|---|---|---|---|"
  if [ -d "$HOME/.claude/projects" ]; then
    for h in "$HOME/.claude/projects"/*/; do
      [ -d "$h" ] || continue
      name=$(basename "$h")
      n=$(find "$h" -maxdepth 1 -name '*.jsonl' 2>/dev/null | wc -l | tr -d ' ')
      echo "| \`$(esc "$name")\` | $(last_modified "$h") | $n | $(match_thread "$name") |"
    done
  fi
  echo
  echo "## Convention check (section 7.4 rule 5)"
  echo
  echo "Rule: each project lives in \`~/Code/<thread-slug>\`, is a git repo with a GitHub remote, and has STATUS.md."
  echo
  while IFS= read -r d; do
    issues=()
    case "$d" in "$HOME/Code/"*) ;; *) issues+=("not under ~/Code");; esac
    [ -d "$d/.git" ] || issues+=("not a git repo")
    git_remote "$d" | grep -q github.com || issues+=("no GitHub remote")
    [ -e "$d/STATUS.md" ] || issues+=("no STATUS.md")
    if [ "${#issues[@]}" -gt 0 ]; then
      joined=$(printf '%s, ' "${issues[@]}"); echo "- \`$(esc "${d/#$HOME/~}")\`: ${joined%, }"
    fi
  done < "$TMP/projects"
  echo
  echo "## Alfredo candidates"
  echo
  echo "Folders whose name mentions alfredo or telegram, and project folders with a Telegram setting name."
  echo "Only file paths and setting NAMES are listed. Values are never printed."
  echo
  while IFS= read -r d; do
    if echo "$(basename "$d")" | grep -qiE 'alfredo|telegram'; then
      echo "- Folder: \`${d/#$HOME/~}\`"
    fi
    for f in "$d"/.env "$d"/.env.* "$d"/.dev.vars "$d"/wrangler.toml "$d"/wrangler.jsonc; do
      [ -f "$f" ] || continue
      keys=$(grep -oE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z0-9_]*(TELEGRAM|TG_|BOT_TOKEN)[A-Za-z0-9_]*' "$f" 2>/dev/null \
             | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//' | sort -u | tr '\n' ' ')
      [ -n "$keys" ] && echo "- Setting names in \`${f/#$HOME/~}\`: $keys"
    done
  done < "$TMP/projects"
} > "$OUT"

echo "Wrote $OUT ($(wc -l < "$TMP/projects" | tr -d ' ') project folders)."
