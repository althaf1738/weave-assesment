#!/usr/bin/env python3
"""
Phase 1: Fetch PostHog PR data from GitHub API.
Pass 1: GraphQL - all merged PRs + reviews (last 90 days)
Pass 2: REST   - file paths for top 50-60 engineers' PRs
"""

import asyncio
import json
import os
import re
import ssl
import sys
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import aiohttp
import certifi
import requests

# ── Config ────────────────────────────────────────────────────────────────────

ROOT = Path(__file__).parent.parent
ENV_FILE = ROOT / ".env"

def load_env():
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())

load_env()

GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN", "")
if not GITHUB_TOKEN or GITHUB_TOKEN == "your_github_pat_here":
    print("ERROR: Set GITHUB_TOKEN in .env file")
    sys.exit(1)

REPO_OWNER = "PostHog"
REPO_NAME = "posthog"
DAYS = 90
CUTOFF_DATE = datetime.now(timezone.utc) - timedelta(days=DAYS)

GRAPHQL_URL = "https://api.github.com/graphql"
REST_BASE = f"https://api.github.com/repos/{REPO_OWNER}/{REPO_NAME}"

HEADERS = {
    "Authorization": f"Bearer {GITHUB_TOKEN}",
    "Accept": "application/vnd.github.v3+json",
}

BOT_PATTERNS = [
    "[bot]", "-bot", "dependabot", "renovate",
    "github-actions", "codecov", "posthog-bot",
    "graphite-app", "stale",
]

# ── Helpers ───────────────────────────────────────────────────────────────────

def is_bot(login: str, author_type: str = "") -> bool:
    if author_type == "Bot":
        return True
    login_lower = login.lower()
    return any(p in login_lower for p in BOT_PATTERNS)

def parse_date(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))

# ── PR Classification (for initial composite in Pass 1) ──────────────────────

CATEGORY_WEIGHTS = {
    "feature": 1.0, "bugfix": 0.8, "performance": 0.9,
    "refactor": 0.5, "documentation": 0.2, "chore": 0.1,
    "infrastructure": 0.7, "security": 1.0, "uncategorized": 0.4,
}

CONVENTIONAL_MAP = {
    "feat": "feature", "fix": "bugfix", "perf": "performance",
    "refactor": "refactor", "docs": "documentation",
    "chore": "chore", "ci": "infrastructure", "build": "infrastructure",
    "test": "chore", "style": "chore",
}

LABEL_KEYWORDS = {
    "feature": "feature", "bug": "bugfix", "fix": "bugfix",
    "performance": "performance", "perf": "performance",
    "refactor": "refactor", "documentation": "documentation",
    "docs": "documentation", "chore": "chore",
    "infrastructure": "infrastructure", "infra": "infrastructure",
    "ci": "infrastructure", "security": "security",
}

BRANCH_PREFIXES = {
    "feat/": "feature", "feature/": "feature",
    "fix/": "bugfix", "bugfix/": "bugfix", "hotfix/": "bugfix",
    "perf/": "performance",
    "infra/": "infrastructure", "ci/": "infrastructure", "deploy/": "infrastructure",
    "refactor/": "refactor", "docs/": "documentation",
    "chore/": "chore", "deps/": "chore",
    "security/": "security", "auth/": "security",
}

TITLE_KEYWORDS = {
    "security": "security", "permission": "security",
    "perf": "performance", "performance": "performance",
    "speed": "performance", "optimize": "performance", "latency": "performance",
    "feat": "feature", "feature": "feature", "add": "feature",
    "new": "feature", "implement": "feature", "introduce": "feature",
    "fix": "bugfix", "bug": "bugfix", "hotfix": "bugfix",
    "patch": "bugfix", "resolve": "bugfix", "crash": "bugfix",
    "infra": "infrastructure", "ci": "infrastructure", "docker": "infrastructure",
    "deploy": "infrastructure", "terraform": "infrastructure",
    "k8s": "infrastructure", "pipeline": "infrastructure",
    "refactor": "refactor", "cleanup": "refactor",
    "migrate": "refactor", "restructure": "refactor",
    "docs": "documentation", "readme": "documentation",
    "changelog": "documentation", "comment": "documentation", "typo": "documentation",
    "chore": "chore", "deps": "chore", "bump": "chore",
    "lint": "chore", "format": "chore",
}

CONVENTIONAL_RE = re.compile(
    r'^(feat|fix|chore|refactor|perf|docs|ci|build|style|test)(\(.*?\))?[!]?:'
)
SCOPE_RE = re.compile(r'^\w+\(([^)]+)\)')


def classify_pr(title: str, labels: list[str], branch: str) -> tuple[str, str]:
    """Returns (category, scope_from_title)."""
    # Priority 1: conventional commit prefix
    m = CONVENTIONAL_RE.match(title)
    if m:
        prefix = m.group(1)
        scope_m = SCOPE_RE.match(title)
        scope = scope_m.group(1) if scope_m else ""
        return CONVENTIONAL_MAP.get(prefix, "chore"), scope

    # Priority 2: labels
    for label in labels:
        ll = label.lower()
        for kw, cat in LABEL_KEYWORDS.items():
            if kw in ll:
                return cat, ""

    # Priority 3: branch prefix
    branch_lower = branch.lower()
    for prefix, cat in BRANCH_PREFIXES.items():
        if branch_lower.startswith(prefix):
            return cat, ""

    # Priority 4: title keywords
    title_lower = title.lower()
    for kw, cat in TITLE_KEYWORDS.items():
        if kw in title_lower:
            return cat, ""

    return "uncategorized", ""


def quick_dim1_score(prs: list[dict]) -> float:
    return sum(CATEGORY_WEIGHTS.get(pr["category"], 0.4) for pr in prs)


def quick_dim4_score(reviews: list[dict], pr_author: str, is_bot_pr: bool) -> dict:
    seen = set()
    points = 0.0
    unique_authors = set()
    for r in reviews:
        if not r.get("author"):
            continue
        reviewer = r["author"]
        if reviewer == pr_author:
            continue
        key = (reviewer, "review")
        if key in seen:
            continue
        seen.add(key)
        state = r.get("state", "")
        body = r.get("body", "") or ""
        p = 0.0
        if state == "APPROVED":
            p = 1.0 if len(body) > 50 else 0.5
        elif state == "CHANGES_REQUESTED":
            p = 1.5
        elif state == "COMMENTED" and len(body) > 100:
            p = 1.0
        if is_bot_pr:
            p *= 0.3
        points += p
        unique_authors.add(reviewer)
    return {"points": points, "unique_authors": unique_authors}


def quick_dim5_score(prs: list[dict]) -> float:
    meaningful = sum(
        1 for pr in prs
        if pr["category"] in ("feature", "bugfix", "performance", "infrastructure", "security")
    )
    return meaningful / len(prs) if prs else 0.0


# ── Pass 1: GraphQL ───────────────────────────────────────────────────────────

GRAPHQL_QUERY = """
query($cursor: String) {
  repository(owner: "PostHog", name: "posthog") {
    pullRequests(
      states: MERGED
      first: 100
      after: $cursor
      orderBy: { field: CREATED_AT, direction: DESC }
    ) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        body
        headRefName
        author {
          login
          __typename
        }
        mergedAt
        createdAt
        additions
        deletions
        changedFiles
        labels(first: 10) { nodes { name } }
        reviews(first: 50) {
          nodes {
            author { login }
            state
            body
          }
        }
      }
    }
  }
}
"""


CHECKPOINT_PATH = ROOT / "data" / "pass1-checkpoint.json"


def graphql_request(cursor: str | None, session: requests.Session, retries: int = 5) -> dict:
    variables = {"cursor": cursor} if cursor else {}
    for attempt in range(retries):
        try:
            resp = session.post(
                GRAPHQL_URL,
                json={"query": GRAPHQL_QUERY, "variables": variables},
                headers=HEADERS,
                timeout=60,
            )
            remaining = int(resp.headers.get("X-RateLimit-Remaining", 9999))
            if remaining < 100:
                print(f"  Rate limit low ({remaining}), sleeping 5s...")
                time.sleep(5)
            resp.raise_for_status()
            data = resp.json()
            if "errors" in data:
                raise RuntimeError(f"GraphQL errors: {data['errors']}")
            return data["data"]["repository"]["pullRequests"]
        except Exception as e:
            if attempt == retries - 1:
                raise
            wait = 2 ** (attempt + 1)
            print(f"  Request failed ({e.__class__.__name__}), retry {attempt+1}/{retries-1} in {wait}s...")
            time.sleep(wait)
            session.close()
            session = requests.Session()
    raise RuntimeError("Exhausted retries")


def save_checkpoint(cursor: str | None, prs: list, bot_prs_excluded: int, bots_seen: set, page: int):
    CHECKPOINT_PATH.parent.mkdir(exist_ok=True)
    CHECKPOINT_PATH.write_text(json.dumps({
        "cursor": cursor,
        "prs": prs,
        "bot_prs_excluded": bot_prs_excluded,
        "bots_seen": list(bots_seen),
        "page": page,
    }))


def load_checkpoint() -> tuple | None:
    if not CHECKPOINT_PATH.exists():
        return None
    try:
        data = json.loads(CHECKPOINT_PATH.read_text())
        print(f"  Resuming from checkpoint: page {data['page']}, {len(data['prs'])} PRs already fetched")
        return data["cursor"], data["prs"], data["bot_prs_excluded"], set(data["bots_seen"]), data["page"]
    except Exception:
        return None


def run_pass1() -> tuple[list[dict], dict]:
    print(f"\n=== Pass 1: GraphQL fetch (cutoff: {CUTOFF_DATE.date()}) ===")
    session = requests.Session()

    # Resume from checkpoint if available
    checkpoint = load_checkpoint()
    if checkpoint:
        cursor, prs, bot_prs_excluded, bots_seen, page = checkpoint
    else:
        prs = []
        cursor = None
        page = 0
        bot_prs_excluded = 0
        bots_seen = set()

    stopped_early = False

    while True:
        page += 1
        result = graphql_request(cursor, session)
        nodes = result["nodes"]
        has_next = result["pageInfo"]["hasNextPage"]
        cursor = result["pageInfo"]["endCursor"]

        for node in nodes:
            merged_at_str = node.get("mergedAt")
            created_at_str = node.get("createdAt")
            if not merged_at_str or not created_at_str:
                continue

            created_at = parse_date(created_at_str)
            merged_at = parse_date(merged_at_str)

            # With CREATED_AT DESC ordering, stop when PRs predate our window by >30d
            # (a PR created >30d before cutoff cannot have been merged in our window)
            if created_at < CUTOFF_DATE - timedelta(days=30):
                stopped_early = True
                break

            # Skip PRs merged before our window but don't stop — keep scanning
            if merged_at < CUTOFF_DATE:
                continue

            author = node.get("author")
            if not author:
                continue
            login = author.get("login", "")
            author_type = author.get("__typename", "")
            if is_bot(login, author_type):
                bot_prs_excluded += 1
                bots_seen.add(login)
                continue

            labels = [l["name"] for l in node["labels"]["nodes"]]
            category, scope = classify_pr(node["title"], labels, node["headRefName"])

            reviews_raw = node["reviews"]["nodes"]
            reviews = []
            for r in reviews_raw:
                if r.get("author"):
                    reviews.append({
                        "author": r["author"]["login"],
                        "state": r["state"],
                        "body": r.get("body", "") or "",
                    })

            prs.append({
                "number": node["number"],
                "title": node["title"],
                "body": (node.get("body") or "")[:2000],
                "headRefName": node["headRefName"],
                "author": login,
                "mergedAt": merged_at_str,
                "additions": node["additions"],
                "deletions": node["deletions"],
                "changedFiles": node["changedFiles"],
                "labels": labels,
                "category": category,
                "scope": scope,
                "reviews": reviews,
                "isBot": False,
            })

        print(f"  Page {page}: fetched {len(nodes)} nodes, total kept: {len(prs)}")

        # Checkpoint every 10 pages
        if page % 10 == 0:
            save_checkpoint(cursor, prs, bot_prs_excluded, bots_seen, page)

        if stopped_early or not has_next:
            break

    # Remove checkpoint on successful completion
    if CHECKPOINT_PATH.exists():
        CHECKPOINT_PATH.unlink()

    metadata = {
        "totalFetched": len(prs),
        "botsExcluded": len(bots_seen),
        "botPRsExcluded": bot_prs_excluded,
        "botLogins": list(bots_seen),
    }
    print(f"Pass 1 done: {len(prs)} PRs, {bot_prs_excluded} bot PRs excluded")
    return prs, metadata


# ── Initial composite for Pass 2 filtering ───────────────────────────────────

def compute_initial_scores(prs: list[dict]) -> dict[str, float]:
    by_engineer: dict[str, dict] = defaultdict(lambda: {"prs": [], "review_points": 0.0, "review_authors": set()})

    bot_authored_pr_numbers = set()

    for pr in prs:
        eng = pr["author"]
        by_engineer[eng]["prs"].append(pr)

    for pr in prs:
        is_bot_pr = pr["author"] not in by_engineer
        review_data = quick_dim4_score(pr["reviews"], pr["author"], is_bot_pr)
        for r in pr["reviews"]:
            if not r.get("author"):
                continue
            reviewer = r["author"]
            if reviewer in by_engineer:
                by_engineer[reviewer]["review_points"] += review_data["points"] / max(len(pr["reviews"]), 1)
                by_engineer[reviewer]["review_authors"].update(review_data["unique_authors"])

    scores = {}
    for eng, data in by_engineer.items():
        eng_prs = data["prs"]
        if not eng_prs:
            continue
        d1 = quick_dim1_score(eng_prs)
        d4 = data["review_points"]
        d5 = quick_dim5_score(eng_prs)
        scores[eng] = d1 * 0.30 + d4 * 0.15 + d5 * 0.15

    return scores


# ── Pass 2: REST file paths ───────────────────────────────────────────────────

# Shared reset timestamp — set by any coroutine that hits a rate limit.
# asyncio is single-threaded so no lock needed.
_rate_limit_reset_ts: float = 0.0


async def fetch_pr_files(session: aiohttp.ClientSession, pr_number: int, semaphore: asyncio.Semaphore, debug: bool = False, retries: int = 6) -> tuple[int, list[str]]:
    global _rate_limit_reset_ts
    url = f"{REST_BASE}/pulls/{pr_number}/files?per_page=100"
    for attempt in range(retries):
        # Honour a global rate-limit pause before acquiring the semaphore.
        if _rate_limit_reset_ts > time.time():
            await asyncio.sleep(_rate_limit_reset_ts - time.time() + 2)

        try:
            async with semaphore:
                async with session.get(url, headers=HEADERS) as resp:
                    if resp.status == 403:
                        body = await resp.text()
                        reset_ts = int(resp.headers.get("X-RateLimit-Reset", 0))
                        is_rate_limit = (
                            resp.headers.get("X-RateLimit-Remaining") == "0"
                            or "rate limit" in body.lower()
                        )
                        if is_rate_limit and reset_ts and attempt < retries - 1:
                            _rate_limit_reset_ts = float(reset_ts)
                            wait = max(reset_ts - time.time() + 5, 60)
                            print(f"  Rate limit hit — sleeping {wait:.0f}s then retrying PR {pr_number}")
                            # Sleep outside semaphore (we exit `async with semaphore` at end of block)
                            continue  # outer `async with semaphore` exits, then we sleep above
                        print(f"  403 Forbidden PR {pr_number}: {body[:200]}")
                        return pr_number, []
                    if resp.status in (429, 503):
                        wait = 2 ** attempt
                        print(f"  {resp.status} on PR {pr_number}, waiting {wait}s")
                        await asyncio.sleep(wait)
                        continue
                    resp.raise_for_status()
                    data = await resp.json()
                    if debug:
                        print(f"  DEBUG PR #{pr_number}: HTTP {resp.status}, {len(data)} files returned")
                    return pr_number, [f["filename"] for f in data]
        except Exception as e:
            if attempt == retries - 1:
                print(f"  Failed PR {pr_number} (attempt {attempt+1}): {e}")
                return pr_number, []
            await asyncio.sleep(2 ** attempt)
    return pr_number, []


async def run_pass2_async(pr_numbers: list[int]) -> dict[int, list[str]]:
    semaphore = asyncio.Semaphore(15)
    ssl_ctx = ssl.create_default_context(cafile=certifi.where())
    connector = aiohttp.TCPConnector(limit=20, ssl=ssl_ctx)
    async with aiohttp.ClientSession(connector=connector) as session:
        # First 5 tasks get debug=True to confirm files are being returned
        tasks = [
            fetch_pr_files(session, n, semaphore, debug=(i < 5))
            for i, n in enumerate(pr_numbers)
        ]
        results = {}
        total = len(tasks)
        done = 0
        for coro in asyncio.as_completed(tasks):
            pr_num, files = await coro
            results[pr_num] = files
            done += 1
            if done % 100 == 0 or done == total:
                print(f"  Pass 2 progress: {done}/{total}")
        return results


def run_pass2(prs: list[dict], top_engineers: set[str]) -> dict[str, list[str]]:
    print(f"\n=== Pass 2: REST file paths for {len(top_engineers)} engineers ===")
    pr_numbers = [pr["number"] for pr in prs if pr["author"] in top_engineers]
    print(f"Fetching file paths for {len(pr_numbers)} PRs...")

    results = asyncio.run(run_pass2_async(pr_numbers))
    return {str(k): v for k, v in results.items()}


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    output_path = ROOT / "data" / "raw-data.json"
    output_path.parent.mkdir(exist_ok=True)

    if "--pass2-only" in sys.argv:
        if not output_path.exists():
            print("ERROR: data/raw-data.json not found. Run without --pass2-only first.")
            sys.exit(1)
        print("=== --pass2-only: skipping Pass 1, loading existing raw-data.json ===")
        existing = json.loads(output_path.read_text())
        prs = existing["prs"]
        initial_scores = compute_initial_scores(prs)
        sorted_engineers = sorted(initial_scores, key=initial_scores.get, reverse=True)
        top_engineers = set(sorted_engineers[:30])  # 30 engineers ≈ 3932 PRs, fits in 5000/hr limit
        print(f"Top {len(top_engineers)} engineers identified for Pass 2 re-fetch")
        file_paths = run_pass2(prs, top_engineers)
        non_empty = sum(1 for v in file_paths.values() if v)
        print(f"\nPass 2 complete: {non_empty}/{len(file_paths)} PRs returned file paths")
        existing["filePaths"] = file_paths
        output_path.write_text(json.dumps(existing, indent=2))
        size_mb = output_path.stat().st_size / 1_000_000
        print(f"Updated raw-data.json filePaths ({size_mb:.1f} MB)")
        return

    prs, meta = run_pass1()

    initial_scores = compute_initial_scores(prs)
    sorted_engineers = sorted(initial_scores, key=initial_scores.get, reverse=True)
    top_engineers = set(sorted_engineers[:44])  # 44 engineers ≈ 4970 PRs, fits in 5000/hr limit
    print(f"\nTop {len(top_engineers)} engineers identified for Pass 2 file path fetch")

    file_paths = run_pass2(prs, top_engineers)

    output = {
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "cutoffDate": CUTOFF_DATE.isoformat(),
        "metadata": meta,
        "prs": prs,
        "filePaths": file_paths,
    }

    output_path.write_text(json.dumps(output, indent=2))
    size_mb = output_path.stat().st_size / 1_000_000
    print(f"\nSaved raw-data.json ({size_mb:.1f} MB)")
    print(f"Total PRs: {len(prs)}, Engineers: {len(initial_scores)}")


if __name__ == "__main__":
    main()
