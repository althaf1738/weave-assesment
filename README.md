# PostHog Engineering Impact Dashboard

> **Who are the top 5 most impactful engineers at PostHog - and why?**

A single-page interactive dashboard answering this question by analyzing 90 days of merged PR data from [PostHog/posthog](https://github.com/PostHog/posthog).

**🔗 Live Dashboard:** https://weave-assesment.vercel.app/

---

## Approach

Every engineer knows that counting lines of code or commits doesn't capture real impact. Instead, I defined **5 dimensions of engineering impact** - each answering a different question an engineering leader would ask - and combined them into a transparent, explainable composite score.

| Dimension | Weight | Question It Answers |
|---|---|---|
| Shipped Product Impact | 30% | Who delivered meaningful product changes? |
| Engineering Effort | 20% | Who tackled complex, difficult work? |
| Ownership & Critical Areas | 20% | Who owns the important parts of the system? |
| Review & Collaboration | 15% | Who improved other engineers' work? |
| Code Durability & Quality | 15% | Did their code survive? How focused is their work? |

Every score on the dashboard is fully traceable - click any dimension to see the exact numbers that produced it.

---

## Why These Dimensions

- **Shipped Product Impact (30%)**: - The most direct measure of value delivered. PostHog follows conventional commits, so every PR self-declares its type: (`feat`, `fix`, `perf`...). We weight these by product value - a feature PR (1.0) that adds new functionality is worth 10× a chore PR (0.1) that bumps a dependency. Bug fixes score 0.8 because they directly affect users. Performance and security score 0.9-1.0 because they protect the product. This is the largest weight because ultimately, what you ship is what matters.
- **Effort Effort (20%)**: Not all PRs are equal difficulty. A 2-file typo fix and a 25-file architectural refactor shouldn't score the same. We bucket PRs by complexity (Trivial through Very Large) and cap at 7 points so one giant migration can't dominate. We use the lower of file-count vs line-count bucket to prevent lockfile inflation - a PR touching 2 files but changing 50k lines is a lockfile update, not complex engineering. Cross-area PRs get a 1.3-1.5× multiplier because changing both backend and frontend in one PR requires broader system understanding.
- **Ownership & Critical Areas (20%)**: An engineer consistently improving HogQL (the query engine that powers all of PostHog's analytics) carries more system risk than one making scattered small changes. We map every PR to a product area using file paths and weight areas by criticality: core systems like HogQL, ingestion, and data models at 1.5×, business-critical systems like API and enterprise features at 1.2×, and standard product features at 1.0×. The score combines depth (how concentrated they are in their primary area) with breadth (how many areas they touch), because both deep specialists and broad architects are valuable.
- **Review & Collaboration (20%)**: Engineers who make other engineers better are force multipliers. But not all reviews are equal - clicking "Approve" without reading the code (0.5 pts) is not the same as filing CHANGES_REQUESTED with detailed feedback (1.5 pts). We use the reviewer's best action per PR, then multiply by how many unique teammates they reviewed (breadth across people) and how many product areas they reviewed across (breadth across code). This surfaces engineers who unblock the entire team, not just their immediate squad.
- **Durability & Quality (15%)**: Shipping fast means nothing if your code breaks. We detect reverts by scanning PR bodies for GitHub's auto-generated "Reverts #N" pattern, penalizing the original author and crediting whoever caught the issue. The meaningful work ratio (features + fixes + performance + infra + security + refactors ÷ total PRs) measures focus - an engineer at 90% meaningful work is more impactful than one at 60% who pads their count with chores and docs. Volume is dampened so the score reflects quality, not just activity.
  
## What's NOT Measured (and Why)

- **Lines of code**: A 50k-line lockfile bump is not engineering impact.
- **Commit count**: Squash-merging vs. many small commits is a workflow preference, not a quality signal.
- **Raw PR count**: 5 high-value features (avg weight 1.0 × √5 ≈ 2.2) correctly outscores 50 chores (avg weight 0.1 × √50 ≈ 0.7).
- **Stars, reactions, comments**: Noisy, gameable.

---

## Data

Analyzed **7,230 merged PRs** from **161 engineers** over 90 days using:
- **GitHub GraphQL API** (Pass 1): All merged PRs with reviews, labels, branch names
- **GitHub REST API** (Pass 2): File paths for top 30 engineers' PRs (~3,932 calls, async batched at 15 concurrent)
- **Bot filtering**: Excluded `[bot]`, `dependabot`, `renovate`, `github-actions`, `posthog-bot`, `graphite-app`, `stale` - both by username pattern and GitHub's `Bot` type

---

## Methodology Details

### PR Classification (4-level priority) (Dimension 1)
1. **Conventional commit prefix** in title: `feat(hogql):` → Feature (1.0)
2. **GitHub labels** with category keywords
3. **Branch name prefix**: `fix/`, `feat/`, `hotfix/`...
4. **Title keyword matching**: last resort

### Complexity Buckets (Dimension 2)
```
Trivial  (1–2 files, <50 lines)     → 1 pt
Small    (3–5 files, <200 lines)    → 2 pts
Medium   (6–15 files, <500 lines)   → 4 pts
Large    (16–30 files, <1500 lines) → 6 pts
Very Large (30+ files, 1500+ lines) → 7 pts (CAPPED)
```
Bucket = `min(file_bucket, line_bucket)`. A lockfile with 50k lines stays Trivial.

Cross-area multiplier: 2 areas = 1.3×, 3+ areas = 1.5×.

### Ownership & Critical Areas (Dimension 3)

Area detection per PR:
1. **File paths** matched against a 35-pattern `FILE_AREA_MAP` covering the full PostHog repo structure (primary source)
2. **Commit scope** exact match e.g. `feat(hogql):` → HogQL (fallback when no file paths)
3. **Auto-derived** from directory structure at 0.5× criticality (catch-all)

Primary area = area with highest `PR count × criticality` (not raw count), so 15 PRs in a 1.5× area can outrank 20 PRs in a 0.8× area.

```
Score = Depth × 0.6 + Breadth × 0.4
  Depth   = (primary_area_PRs / total_PRs) × primary_criticality
  Breadth = log1p(all unique areas touched) / log1p(15)
```

Criticality tiers: HogQL / Ingestion / Core Models / CDP / HogVM = 1.5×, Enterprise / API / Warehouse / Rust Services / Session Replay = 1.2×, Product Features = 1.0×, Frontend Platform = 0.8×, Infra/Scripts = 0.5×, CI/Docs = 0.3×.

### Review Quality (Dimension 4)
```
CHANGES_REQUESTED         → 1.5 pts
Approval + comment        → 1.0 pts
Approval only             → 0.5 pts
Comment-only (>100 chars) → 1.0 pts
Bot PR review             → × 0.3 discount
Self-review               → excluded
```
For each PR, only the reviewer's highest-value action counts (not the first).

Score = `avg quality × √(PRs reviewed) × author breadth (1.0–1.5×) × area spread (1.0–1.4×)`

### Durability (Dimension 5)

Meaningful categories: feature, bugfix, performance, infrastructure, security, refactor.

Volume factor = `min(√total_PRs / √50, 1.0)` - reaches full weight at 50 PRs, capped beyond that. This prevents engineers with 3 perfect PRs from outscoring steady contributors while not penalizing anyone with 50+ PRs.

Revert detection scans all PR bodies for GitHub's auto-generated `Reverts #NNNN` pattern.

```
base_quality = stability × 0.4 + meaningful_ratio × 0.6
quality      = min(base_quality + revert_bonus × 0.1, 1.0)
score        = quality × vol_factor
```

Authoring reverts gives a small additive bonus (max 0.1) - it can't rescue a low quality score but acknowledges the value of identifying broken code.

### Normalization
- Dimensions 1–4: `log1p` compression + min-max normalization (prevents outliers from compressing the middle)
- Dimension 5: plain min-max (scores already bounded 0–1)
- Final composite = weighted sum × 100

### Volume Scaling Philosophy

Every volume-dependent dimension uses `avg_quality × √(PR_count)`:
- √ gives diminishing returns: going from 1→10 PRs matters a lot, 100→200 barely matters
- The average ensures quality isn't drowned by volume
- Together: someone with 210 features + 90 chores correctly outscores someone with 50 features, but 300 chore PRs can never beat 50 feature PRs

---

## Tech Stack

- **Data fetching**: Python 3 + `requests` (GraphQL) + `aiohttp` (async REST)
- **Data processing**: Python 3, stdlib only
- **Dashboard**: React 18 + Vite 6
- **Charts**: Recharts (radar chart + bar chart)
- **Styling**: Custom CSS
- **Hosting**: Vercel (static build, loads in <2 seconds)

---

## Project Structure

```
posthog-impact/
├── scripts/
│   ├── fetch-data.py          # Pass 1 (GraphQL) + Pass 2 (REST file paths)
│   └── process-scores.py      # Scoring pipeline → dashboard-data.json
├── dashboard/
│   ├── src/
│   │   ├── App.jsx            # Main dashboard layout
│   │   ├── data.json          # Pre-computed scores (static, no API calls on load)
│   │   └── components/
│   │       ├── TopEngineers.jsx     # Engineer cards + expandable dimension detail
│   │       ├── DimensionRadar.jsx   # Radar chart per engineer
│   │       ├── TeamOverview.jsx     # Team-level stats
│   │       └── Methodology.jsx      # Collapsible methodology panel
│   └── package.json
└── README.md
```

---

## Running Locally

The dashboard uses pre-computed data - no API calls needed to view it:

```bash
cd dashboard && npm install && npm run dev
```

To re-run the full data pipeline (requires a GitHub personal access token with public repo read access):

```bash
echo "GITHUB_TOKEN=ghp_your_token" > .env
pip3 install aiohttp requests
python3 scripts/fetch-data.py        # ~20 min (GraphQL + async REST)
python3 scripts/process-scores.py    # ~5 sec
cp data/dashboard-data.json dashboard/src/data.json
cd dashboard && npm run dev
```

---

## Known Limitations

- **File path analysis** limited to top 30 engineers by initial composite score - fetching all 7,230 PRs' file paths would require 7,230+ REST calls
- **Review depth** approximated by comment character length (>50 chars = substantive approval; >100 chars = substantive comment) - not a perfect proxy
- **Multiple GitHub accounts** for the same person treated as separate engineers
- **Inline review comments** (line-level) not counted; only PR-level reviews
- **Area criticality weights** assigned based on architectural judgment, not empirical measurement
