#!/usr/bin/env python3
"""
Phase 2: Compute 5-dimension impact scores from raw-data.json.
Scores only the top 30 engineers (those with file path coverage).
Outputs dashboard-data.json.
"""

import json
import math
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).parent.parent

# ── Constants ─────────────────────────────────────────────────────────────────

CATEGORY_WEIGHTS = {
    "feature": 1.0, "bugfix": 0.8, "performance": 0.9,
    "refactor": 0.5, "documentation": 0.2, "chore": 0.1,
    "infrastructure": 0.7, "security": 1.0, "uncategorized": 0.4,
}

MEANINGFUL_CATS = {"feature", "bugfix", "performance", "infrastructure", "security", "refactor"}

# Fallback-only scope map — used exclusively when a PR has zero file paths.
# Exact match only (scope_lower == key). Confirmed from real PostHog PRs.
SCOPE_AREA_MAP = {
    "hogql":          ("Query Engine (HogQL)", 1.5),
    "ingestion":      ("Ingestion Pipeline",   1.5),
    "cdp":            ("Ingestion Pipeline",   1.5),
    "warehouse":      ("Data Warehouse",       1.2),
    "data-warehouse": ("Data Warehouse",       1.2),
    "billing":        ("Billing",              1.2),
    "error-tracking": ("Error Tracking",       1.2),
    "batch-exports":  ("Data Pipeline",        1.0),
    "web-analytics":  ("Web Analytics",        1.0),
    "feature-flags":  ("Feature Flags",        1.0),
    "experiments":    ("Experiments",          1.0),
    "surveys":        ("Surveys",              1.0),
    "session-replay": ("Session Replay",       1.0),
    "cohorts":        ("Cohorts",              1.0),
    "toolbar":        ("Toolbar",              0.8),
}

FILE_AREA_MAP = [
    # Core backend — highest criticality (1.5×)
    ("posthog/hogql/",              "Query Engine (HogQL)",  1.5),
    ("posthog/queries/",            "Query Engine",          1.5),
    ("plugin-server/",              "Ingestion Pipeline",    1.5),
    ("posthog/models/",             "Core Data Models",      1.5),
    ("posthog/cdp/",                "CDP / Data Pipelines",  1.5),
    ("hogvm/",                      "HogVM Runtime",         1.5),
    # Platform & data (1.2×)
    ("ee/",                         "Enterprise Features",   1.2),
    ("posthog/api/",                "API Layer",             1.2),
    ("posthog/warehouse/",          "Data Warehouse",        1.2),
    ("posthog/batch_exports/",      "Batch Exports",         1.2),
    ("rust/",                       "Rust Services",         1.2),
    ("posthog/session_recordings/", "Session Replay",        1.2),
    # Product features (1.0×) — more specific frontend paths must precede "frontend/"
    ("posthog/temporal/",           "Workflow Engine",       1.0),
    ("products/",                   "Product Code",          1.0),
    ("frontend/src/scenes/",        "Frontend Product UI",   1.0),
    ("frontend/src/queries/",       "Frontend Queries",      1.0),
    ("posthog/tasks/",              "Background Tasks",      1.0),
    ("services/",                   "Microservices",         1.0),
    ("common/",                     "Shared Libraries",      1.0),
    ("funnel-udf/",                 "Funnel Engine",         1.0),
    ("livestream/",                 "Livestream Service",    1.0),
    ("nodejs/",                     "Node Services",         1.0),
    # Frontend & tooling (0.8×)
    ("frontend/src/lib/",           "Frontend Platform",     0.8),
    ("frontend/src/toolbar/",       "Toolbar",               0.8),
    ("frontend/",                   "Frontend (Other)",      0.8),
    ("cli/",                        "CLI Tool",              0.8),
    # Infrastructure (0.5×)
    ("docker/",                     "Docker Config",         0.5),
    ("terraform/",                  "Infrastructure",        0.5),
    ("bin/",                        "Scripts",               0.5),
    ("tools/",                      "Dev Tools",             0.5),
    ("proto/",                      "Protocol Buffers",      0.5),
    # Low-signal (0.3×)
    (".github/",                    "CI/CD Config",          0.3),
    ("docs/",                       "Documentation",         0.3),
    ("playwright/",                 "E2E Tests",             0.3),
    ("posthog/settings/",           "Configuration",         0.3),
]

GENERATED_SUFFIXES = (".lock", ".snap", "-lock.json", "yarn.lock", "package-lock.json")

TOP_N = 30  # engineers to score (must match fetch-data.py's pass-2 selection)

# ── Area detection ─────────────────────────────────────────────────────────────

def _areas_from_files(file_list: list[str]) -> dict[str, float]:
    """Primary source. Returns area→criticality from file paths."""
    areas: dict[str, float] = {}
    real_files = [f for f in file_list if not any(f.endswith(s) for s in GENERATED_SUFFIXES)]

    if not real_files and file_list:
        return {"Generated Files": 0.1}

    for fpath in real_files:
        matched = False
        for prefix, area, crit in FILE_AREA_MAP:
            if fpath.startswith(prefix):
                if area not in areas:
                    areas[area] = crit
                matched = True
                break
        if not matched:
            # Auto-derive from first two path components: "posthog/views/" → "Posthog/Views"
            parts = fpath.split('/')
            key = "/".join(parts[:2]) if len(parts) >= 2 else parts[0]
            area_name = key.replace('-', ' ').replace('_', ' ').title()
            if area_name not in areas:
                areas[area_name] = 0.7
    return areas


def _areas_from_scope(scope: str) -> dict[str, float]:
    """Fallback source. Exact match only."""
    if not scope:
        return {}
    result = SCOPE_AREA_MAP.get(scope.lower())
    return {result[0]: result[1]} if result else {}


def get_pr_areas(pr: dict, file_paths: dict) -> dict[str, float]:
    """
    Returns area→criticality for a PR.
    Priority: file paths (primary) → scope (fallback) → General (default).
    """
    pr_files = file_paths.get(str(pr["number"]), [])
    if pr_files:
        areas = _areas_from_files(pr_files)
        if areas:
            return areas
    # No file paths, or files matched nothing — try scope
    areas = _areas_from_scope(pr.get("scope", ""))
    if areas:
        return areas
    return {"General": 0.5}

# ── Dimension 1: Shipped Product Impact ───────────────────────────────────────

def compute_dim1(eng_prs: list[dict]) -> tuple[float, dict]:
    details = defaultdict(int)
    total = 0.0
    for pr in eng_prs:
        cat = pr["category"]
        weight = CATEGORY_WEIGHTS.get(cat, 0.4)
        total += weight
        details[cat] += 1
    avg = total / len(eng_prs) if eng_prs else 0.0
    return avg * math.sqrt(len(eng_prs)), dict(details)

# ── Dimension 2: Engineering Effort ───────────────────────────────────────────

def complexity_bucket(files_changed: int, lines_changed: int) -> int:
    file_bucket = (
        1 if files_changed <= 2 else
        2 if files_changed <= 5 else
        4 if files_changed <= 15 else
        6 if files_changed <= 30 else 7
    )
    line_bucket = (
        1 if lines_changed < 50 else
        2 if lines_changed < 200 else
        4 if lines_changed < 500 else
        6 if lines_changed < 1500 else 7
    )
    return min(file_bucket, line_bucket)


def cross_area_multiplier(areas: dict) -> float:
    n = len(areas)
    return 1.0 if n <= 1 else 1.3 if n == 2 else 1.5


def compute_dim2(eng_prs: list[dict], file_paths: dict) -> tuple[float, dict]:
    raw = 0.0
    details = defaultdict(int)
    cross_area_prs = 0

    for pr in eng_prs:
        lines = pr["additions"] + pr["deletions"]
        bucket = min(complexity_bucket(pr["changedFiles"], lines), 7)
        areas = get_pr_areas(pr, file_paths)
        mult = cross_area_multiplier(areas)
        if mult > 1.0:
            cross_area_prs += 1
        raw += bucket * mult

        bucket_name = (
            "trivial" if bucket == 1 else
            "small"   if bucket == 2 else
            "medium"  if bucket == 4 else
            "large"   if bucket == 6 else "very_large"
        )
        details[bucket_name] += 1

    details["crossAreaPRs"] = cross_area_prs
    per_pr_avg = raw / len(eng_prs) if eng_prs else 0.0
    return per_pr_avg * math.sqrt(len(eng_prs)), dict(details)

# ── Dimension 3: Ownership & Critical Areas ────────────────────────────────────

def compute_dim3(eng_prs: list[dict], file_paths: dict) -> tuple[float, dict]:
    # best-per-PR area for depth (no double-counting per PR)
    area_counts: dict[str, int] = defaultdict(int)
    area_crit: dict[str, float] = {}
    # all areas touched across all PRs for breadth
    all_areas_touched: set[str] = set()

    for pr in eng_prs:
        areas = get_pr_areas(pr, file_paths)
        best_area = max(areas, key=areas.get)
        area_counts[best_area] += 1
        area_crit[best_area] = areas[best_area]
        all_areas_touched.update(areas.keys())  # breadth tracks every area touched

    # Primary area by weighted impact (count × criticality), not raw count
    primary_area = max(
        area_counts,
        key=lambda a: area_counts[a] * area_crit.get(a, 0.5)
    )
    primary_prs = area_counts[primary_area]
    primary_crit = area_crit[primary_area]
    total_prs = len(eng_prs) or 1

    depth_raw = (primary_prs / total_prs) * primary_crit       # [0, 1.5]
    breadth_raw = len(all_areas_touched)                        # all unique areas touched
    breadth_norm = math.log1p(breadth_raw) / math.log1p(15)    # [0, 1]

    return depth_raw * 0.6 + breadth_norm * 0.4, {
        "primaryArea": primary_area,
        "primaryAreaPRs": primary_prs,
        "areasCount": breadth_raw,
        "areaBreakdown": dict(area_counts),
    }

# ── Dimension 4: Review & Collaboration ───────────────────────────────────────

def _review_score(state: str, body: str, is_bot_pr: bool) -> float:
    body_len = len(body)
    if state == "APPROVED":
        p = 1.0 if body_len > 50 else 0.5
    elif state == "CHANGES_REQUESTED":
        p = 1.5
    elif state == "COMMENTED" and body_len > 100:
        p = 1.0
    else:
        p = 0.0
    return p * 0.3 if is_bot_pr else p


def compute_dim4(all_prs: list[dict], login: str, bot_pr_numbers: set, file_paths: dict) -> tuple[float, dict]:
    best_per_pr: dict[int, float] = {}
    pr_author_map: dict[int, str] = {}
    pr_state_map: dict[int, str] = {}
    unique_authors_reviewed: set[str] = set()
    areas_reviewed: set[str] = set()

    for pr in all_prs:
        pr_num = pr["number"]
        pr_author = pr["author"]
        is_bot_pr = pr_num in bot_pr_numbers

        for r in pr["reviews"]:
            reviewer = r.get("author", "")
            if reviewer != login or reviewer == pr_author:
                continue
            p = _review_score(r.get("state", ""), r.get("body", "") or "", is_bot_pr)
            if p > best_per_pr.get(pr_num, -1):
                best_per_pr[pr_num] = p
                pr_author_map[pr_num] = pr_author
                pr_state_map[pr_num] = r.get("state", "")

    type_counts: dict[str, int] = defaultdict(int)
    pr_lookup = {p["number"]: p for p in all_prs}
    for pr_num in best_per_pr:
        unique_authors_reviewed.add(pr_author_map[pr_num])
        state = pr_state_map[pr_num]
        if state == "APPROVED":
            type_counts["approvals"] += 1
        elif state == "CHANGES_REQUESTED":
            type_counts["changesRequested"] += 1
        elif state == "COMMENTED":
            type_counts["commentOnly"] += 1
        pr_areas = get_pr_areas(pr_lookup[pr_num], file_paths)
        areas_reviewed.update(pr_areas.keys())

    n_prs = len(best_per_pr)
    n_authors = len(unique_authors_reviewed)
    author_mult = 1.0 if n_authors <= 3 else 1.3 if n_authors <= 8 else 1.5
    n_areas = len(areas_reviewed)
    area_mult = 1.0 if n_areas <= 1 else 1.2 if n_areas <= 3 else 1.4
    avg_quality = sum(best_per_pr.values()) / n_prs if n_prs else 0.0

    return avg_quality * math.sqrt(n_prs) * author_mult * area_mult, {
        "prsReviewed": n_prs,
        "uniqueAuthorsReviewed": n_authors,
        "areasReviewed": n_areas,
        "approvals": type_counts["approvals"],
        "changesRequested": type_counts["changesRequested"],
        "commentOnly": type_counts["commentOnly"],
    }

# ── Dimension 5: Code Durability ──────────────────────────────────────────────

REVERT_BODY_RE = re.compile(r'[Rr]everts?\s+#(\d+)')
REVERT_TITLE_RE = re.compile(r'[Rr]evert.*#(\d+)')


def compute_dim5_all(all_prs: list[dict]) -> tuple[dict[str, int], dict[str, int], bool]:
    pr_by_number: dict[int, str] = {pr["number"]: pr["author"] for pr in all_prs}
    reverted_authors: dict[str, int] = defaultdict(int)
    revert_authored: dict[str, int] = defaultdict(int)

    for pr in all_prs:
        body = pr.get("body", "") or ""
        m = REVERT_BODY_RE.search(body) or REVERT_TITLE_RE.search(pr.get("title", ""))
        if m:
            original_author = pr_by_number.get(int(m.group(1)))
            if original_author:
                reverted_authors[original_author] += 1
            revert_authored[pr["author"]] += 1

    has_reverts = bool(reverted_authors or revert_authored)
    return dict(reverted_authors), dict(revert_authored), has_reverts


def compute_dim5_engineer(
    eng_prs: list[dict],
    reverted_count: int,
    revert_authored: int,
    has_reverts_in_dataset: bool,
) -> tuple[float, dict]:
    total = len(eng_prs)
    meaningful = sum(1 for pr in eng_prs if pr["category"] in MEANINGFUL_CATS)
    ratio = meaningful / total if total > 0 else 0.0
    # Dampened volume: full weight at 50 PRs, capped at 1.0 beyond that
    vol_factor = min(math.sqrt(total) / math.sqrt(50), 1.0) if total > 0 else 0.0

    if has_reverts_in_dataset:
        stability = max(0.0, (total - reverted_count) / total) if total > 0 else 1.0
        revert_bonus = min(revert_authored * 0.5, 1.0)
        quality = min(stability * 0.4 + ratio * 0.6 + revert_bonus * 0.1 , 1.0)
        raw = quality * vol_factor
    else:
        raw = ratio * vol_factor

    return raw, {
        "meaningfulPRRatio": round(ratio, 3),
        "revertedPRs": reverted_count,
        "revertAuthored": revert_authored,
    }

# ── Normalization ──────────────────────────────────────────────────────────────

def normalize_dimension(scores: dict[str, float]) -> dict[str, float]:
    """log1p compression + min-max. Use for dims whose raw scores span a wide range."""
    compressed = {k: math.log1p(max(v, 0.0)) for k, v in scores.items()}
    values = list(compressed.values())
    min_v, max_v = min(values), max(values)
    if max_v == min_v:
        return {k: 0.5 for k in scores}
    return {k: (v - min_v) / (max_v - min_v) for k, v in compressed.items()}


def normalize_minmax(scores: dict[str, float]) -> dict[str, float]:
    """Plain min-max. Use when raw scores are already in a bounded range (e.g. 0-1)."""
    values = list(scores.values())
    min_v, max_v = min(values), max(values)
    if max_v == min_v:
        return {k: 0.5 for k in scores}
    return {k: (v - min_v) / (max_v - min_v) for k, v in scores.items()}

# ── Main ───────────────────────────────────────────────────────────────────────

def main():
    raw_path = ROOT / "data" / "raw-data.json"
    out_path = ROOT / "data" / "dashboard-data.json"

    if not raw_path.exists():
        print("ERROR: data/raw-data.json not found. Run fetch-data.py first.")
        sys.exit(1)

    print("Loading raw-data.json...")
    raw = json.loads(raw_path.read_text())
    all_prs = raw["prs"]
    file_paths = raw["filePaths"]
    fetch_meta = raw["metadata"]
    cutoff_str = raw["cutoffDate"]
    fetched_str = raw["fetchedAt"]

    # Group all PRs by engineer
    by_engineer_all: dict[str, list[dict]] = defaultdict(list)
    for pr in all_prs:
        by_engineer_all[pr["author"]].append(pr)

    # Select top 30 by initial d1 score (matches fetch-data.py pass-2 selection)
    initial_scores = {
        eng: sum(CATEGORY_WEIGHTS.get(p["category"], 0.4) for p in prs)
        for eng, prs in by_engineer_all.items()
    }
    top30_logins = set(sorted(initial_scores, key=initial_scores.get, reverse=True)[:TOP_N])
    by_engineer = {e: by_engineer_all[e] for e in top30_logins}
    engineers = sorted(top30_logins)
    print(f"Total engineers in dataset: {len(by_engineer_all)}, PRs: {len(all_prs)}")
    print(f"Scoring top {len(engineers)} engineers ({sum(len(v) for v in by_engineer.values())} PRs)")

   
    bot_pr_numbers: set[int] = set()
    reverted_authors, revert_authored_map, has_reverts = compute_dim5_all(all_prs)

    d1_raw, d2_raw, d3_raw, d4_raw, d5_raw = {}, {}, {}, {}, {}
    details_map = {}

    for login, eng_prs in by_engineer.items():
        d1, det1 = compute_dim1(eng_prs)
        d2, det2 = compute_dim2(eng_prs, file_paths)
        d3, det3 = compute_dim3(eng_prs, file_paths)
        d4, det4 = compute_dim4(all_prs, login, bot_pr_numbers, file_paths)
        d5, det5 = compute_dim5_engineer(
            eng_prs,
            reverted_authors.get(login, 0),
            revert_authored_map.get(login, 0),
            has_reverts,
        )
        d1_raw[login] = d1
        d2_raw[login] = d2
        d3_raw[login] = d3
        d4_raw[login] = d4
        d5_raw[login] = d5
        details_map[login] = {
            "shipped_impact": det1,
            "effort": det2,
            "ownership": det3,
            "review": det4,
            "durability": det5,
        }

    # Normalize across top 30 only
    d1_norm = normalize_dimension(d1_raw)
    d2_norm = normalize_dimension(d2_raw)
    d3_norm = normalize_dimension(d3_raw)
    d4_norm = normalize_dimension(d4_raw)
    d5_norm = normalize_minmax(d5_raw)

    WEIGHTS = [0.30, 0.20, 0.20, 0.15, 0.15]
    composites = {
        login: (
            d1_norm[login] * WEIGHTS[0] +
            d2_norm[login] * WEIGHTS[1] +
            d3_norm[login] * WEIGHTS[2] +
            d4_norm[login] * WEIGHTS[3] +
            d5_norm[login] * WEIGHTS[4]
        ) * 100
        for login in engineers
    }

    ranked = sorted(engineers, key=composites.get, reverse=True)

    top_engineers_out = []
    for rank_idx, login in enumerate(ranked[:5], 1):
        eng_prs = by_engineer[login]
        det = details_map[login]
        top_engineers_out.append({
            "rank": rank_idx,
            "login": login,
            "avatarUrl": f"https://avatars.githubusercontent.com/{login}",
            "compositeScore": round(composites[login], 1),
            "totalPRs": len(eng_prs),
            "totalReviews": det["review"]["prsReviewed"],
            "dimensions": {
                "shipped_impact": {
                    "raw": round(d1_raw[login], 2),
                    "normalized": round(d1_norm[login], 3),
                    "weighted": round(d1_norm[login] * WEIGHTS[0] * 100, 1),
                    "details": det["shipped_impact"],
                },
                "effort": {
                    "raw": round(d2_raw[login], 2),
                    "normalized": round(d2_norm[login], 3),
                    "weighted": round(d2_norm[login] * WEIGHTS[1] * 100, 1),
                    "details": det["effort"],
                },
                "ownership": {
                    "raw": round(d3_raw[login], 2),
                    "normalized": round(d3_norm[login], 3),
                    "weighted": round(d3_norm[login] * WEIGHTS[2] * 100, 1),
                    "details": det["ownership"],
                },
                "review": {
                    "raw": round(d4_raw[login], 2),
                    "normalized": round(d4_norm[login], 3),
                    "weighted": round(d4_norm[login] * WEIGHTS[3] * 100, 1),
                    "details": det["review"],
                },
                "durability": {
                    "raw": round(d5_raw[login], 3),
                    "normalized": round(d5_norm[login], 3),
                    "weighted": round(d5_norm[login] * WEIGHTS[4] * 100, 1),
                    "details": det["durability"],
                },
            },
        })

    cat_totals: dict[str, int] = defaultdict(int)
    for pr in all_prs:
        cat_totals[pr["category"]] += 1

    cutoff_dt = datetime.fromisoformat(cutoff_str)
    fetched_dt = datetime.fromisoformat(fetched_str)

    output = {
        "metadata": {
            "repo": f"{raw.get('owner', 'PostHog')}/posthog",
            "dateRange": {
                "start": cutoff_dt.strftime("%Y-%m-%d"),
                "end": fetched_dt.strftime("%Y-%m-%d"),
            },
            "totalPRs": len(all_prs),
            "totalEngineers": len(by_engineer_all),
            "scoredEngineers": len(engineers),
            "botsExcluded": fetch_meta.get("botsExcluded", 0),
            "botPRsExcluded": fetch_meta.get("botPRsExcluded", 0),
            "revertsDetected": sum(reverted_authors.values()),
            "noRevertsInDataset": not has_reverts,
        },
        "teamStats": {
            "prsByCategory": dict(cat_totals),
            "totalReviews": sum(len(pr["reviews"]) for pr in all_prs),
            "averagePRsPerEngineer": round(len(all_prs) / len(by_engineer_all), 1),
            "revertsDetected": sum(reverted_authors.values()),
        },
        "dimensions": [
            {"id": "shipped_impact", "name": "Shipped Product Impact",     "weight": 0.30, "description": "Category-weighted value of merged PRs. Features and security work score highest; chores and docs score lowest."},
            {"id": "effort",         "name": "Engineering Effort",          "weight": 0.20, "description": "Complexity of work based on diff size buckets (capped to prevent lockfile inflation) and cross-area multiplier for PRs spanning multiple product areas."},
            {"id": "ownership",      "name": "Ownership & Critical Areas",  "weight": 0.20, "description": "Depth of contribution in critical PostHog modules (HogQL, ingestion, core models weighted 1.5x) combined with breadth across product areas."},
            {"id": "review",         "name": "Review & Collaboration",      "weight": 0.15, "description": "Quality-weighted review contributions. CHANGES_REQUESTED scores highest. Multiplied by number of unique teammates reviewed and area spread."},
            {"id": "durability",     "name": "Code Durability & Quality",   "weight": 0.15, "description": "Ratio of meaningful PRs (features + fixes) to total PRs, penalized for reverted code, with bonus for identifying and reverting broken code."},
        ],
        "topEngineers": top_engineers_out,
        "allEngineers": [
            {
                "login": login,
                "compositeScore": round(composites[login], 1),
                "totalPRs": len(by_engineer[login]),
            }
            for login in ranked
        ],
    }

    out_path.write_text(json.dumps(output, indent=2))
    print(f"Wrote dashboard-data.json")
    print(f"Top 5 engineers:")
    for e in output["topEngineers"]:
        print(f"  #{e['rank']} {e['login']}: {e['compositeScore']} (PRs: {e['totalPRs']}, Reviews: {e['totalReviews']})")

    if not has_reverts:
        print("\nNote: No reverts detected — Dimension 5 uses efficiency ratio only.")


if __name__ == "__main__":
    main()
