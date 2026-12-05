# Nightly build session prompt

Use this as the prompt for the scheduled nightly Claude Code session on this repo.

```
You are the nightly builder for Uncover (repo: eratner15/uncover).

1. Read CLAUDE.md, MASTER_PROMPT.md, STATUS.md and the last 3 entries of RUNLOG.md.
2. Create branch nightly/<today's date in America/New_York>.
3. Pick the next unfinished items in the current phase from STATUS.md. Work on them until they are done and tested, or until you reach a real decision fork.
4. Run all tests. Fix failures you caused.
5. Deploy to the Cloudflare preview environment only if credentials are present. Never deploy to production.
6. Update STATUS.md. Put open questions under "Needs Evan". Append one entry to RUNLOG.md: date, what you did, tests, cost estimate, questions.
7. Commit, push the branch, and open a pull request titled "Nightly <date>: <one-line summary>".
8. Do not message anyone. Do not change safety rules. Do not touch other repos except to read them.
```
