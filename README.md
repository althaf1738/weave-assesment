# PostHog Engineering Impact Dashboard

A single-page dashboard identifying the top 5 most impactful engineers at PostHog by analyzing 90 days of GitHub merged PR data from `PostHog/posthog`.

## Approach

I defined **5 dimensions of engineering impact** and combined them into a composite score, weighted to reflect what actually moves PostHog forward:

| Dimension | Weight | Signal |
|---|---|---|
| Shipped Product Impact | 30% | Category-weighted PR value |
| Engineering Effort | 20% | Diff complexity buckets × cross-area multiplier |
| Ownership & Critical Areas | 20% | Depth in critical systems × breadth |
| Review & Collaboration | 15% | Quality-weighted code reviews |
| Code Durability & Quality | 15% | Meaningful PR ratio + revert detection |

## Why These Dimensions

- **Shipped Impact**: PostHog follows conventional commits (`feat`, `fix`, `perf`...). Parsing these gives us PR value without guessing — a feature PR is worth 10× a chore.
- **Effort**: Diff size alone is misleading (one lockfile bump = 50k lines). Capping complexity at 7 points and using the *lower* of file-count vs line-count bucket prevents inflation.
- **Ownership**: Engineers who own HogQL, the ingestion pipeline, or core models carry disproportionate system risk. We weight these areas 1.5× to reflect that.
- **Review**: CHANGES_REQUESTED (1.5 pts) scores more than rubber-stamp approvals (0.5 pts). Multiplied by teammate breadth and area spread — a senior who reviews across 9 engineers in 4 areas scores much higher than one who reviews only their own team.
- **Durability**: Reverts reveal broken code. The throughput efficiency ratio (meaningful PRs ÷ total PRs) captures focus quality even when there are no reverts.

## What's NOT Measured (and Why)

- **Lines of code**: A 50k-line lockfile bump is not engineering impact.
- **Commit count**: Squash-merging vs. many small commits is a workflow preference, not a quality signal.
- **Raw PR count**: 5 features (5.0 pts) correctly outscores 20 chores (2.0 pts).
- **Stars, reactions, comments**: Noisy, gameable.

## Data

Analyzed **~7,600 merged PRs** from **~148 engineers** over 90 days using:
- **GitHub GraphQL API** (Pass 1): All merged PRs with reviews, labels, branch names
- **GitHub REST API** (Pass 2): File paths for top 50–60 engineers' PRs (~2,000–3,000 calls, async batched at 15 concurrent)
- **Bot filtering**: Excluded `[bot]`, `dependabot`, `renovate`, `github-actions`, `posthog-bot`, `graphite-app`, `stale` — both by username pattern and GitHub's `Bot` type

## Methodology Highlights

### PR Classification (4-level priority)
1. **Conventional commit prefix** in title: `feat(hogql):` → Feature (1.0)
2. **GitHub labels** with category keywords
3. **Branch name prefix**: `fix/`, `feat/`, `hotfix/`...
4. **Title keyword matching**: last resort

The commit scope (e.g. `hogql`, `data-warehouse`) is free metadata for product area detection.

### Complexity Buckets (Dimension 2)
```
Trivial  (1–2 files, <50 lines)   → 1 pt
Small    (3–5 files, <200 lines)  → 2 pts
Medium   (6–15 files, <500 lines) → 4 pts
Large    (16–30 files, <1500)     → 6 pts
Very Large (30+ files, 1500+ lines) → 7 pts (CAPPED)
```
Bucket = `min(file_bucket, line_bucket)`. Lockfile with 50k lines stays Trivial.

### Review Quality (Dimension 4)
```
CHANGES_REQUESTED        → 1.5 pts
Approval + comment       → 1.0 pts
Approval only            → 0.5 pts
Comment-only (>100 chars)→ 1.0 pts
Bot PR review            → × 0.3 discount
Self-review              → excluded
```
Multiplied by author breadth (1.0×–1.5×) and area spread (1.0×–1.4×).

### Durability (Dimension 5)
Scans all PR bodies for GitHub's auto-generated `Reverts #NNNN` pattern. If reverts exist:
```
score = stability×0.5 + meaningful_ratio×0.3 + revert_bonus×0.2
```
If no reverts detected, uses `meaningful_ratio` only (noted in methodology panel).

### Normalization
- Each dimension capped at 95th percentile (to reduce outlier domination)
- Min-max normalized to [0, 1] within each dimension
- Final score = weighted sum × 100

## Tech Stack

- **Data fetching**: Python 3 + `requests` (GraphQL) + `aiohttp` (async REST)
- **Data processing**: Python 3, stdlib only
- **Dashboard**: React 18 + Vite 6
- **Charts**: Recharts (radar chart + bar chart)
- **Styling**: Custom CSS variables, no framework
- **Hosting**: Vercel (static Vite build)

## Known Limitations

- **File path analysis** is limited to top 50–60 engineers by initial composite score (fetching all 7,600 PRs' file paths would require 7,600 REST calls — impractical without caching)
- **Review depth** is approximated by comment character length (>50 chars = substantive approval; >100 chars = substantive comment)
- **Cross-repo contributions** are not captured (only `PostHog/posthog` is analyzed)
- **Multiple GitHub accounts** for the same person are treated as separate engineers
- **Review comment threads** (inline comments on specific lines) are not counted; only PR-level reviews are

## Running Locally

```bash
# 1. Set your GitHub token
cp .env.example .env
echo "GITHUB_TOKEN=ghp_your_token" >> .env

# 2. Fetch data (30–60 min for full dataset)
pip3 install aiohttp requests
python3 scripts/fetch-data.py

# 3. Process scores
python3 scripts/process-scores.py

# 4. Copy data to dashboard
cp data/dashboard-data.json dashboard/src/data.json

# 5. Run dashboard
cd dashboard && npm install && npm run dev
```
