import React, { useState } from 'react'
import { DIM_COLORS, dimensions } from '../App'

const code = {
  background: 'var(--surface2)',
  border: '1px solid var(--border)',
  borderRadius: 3,
  padding: '1px 4px',
  fontFamily: 'monospace',
  fontSize: 10,
  color: 'var(--text)',
}

const SECTIONS = [
  {
    id: 'shipped_impact',
    title: '1. Shipped Product Impact (30%)',
    color: '#f97316',
    content: (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <p>Every merged PR is classified using 4-level priority (first match wins):</p>
        <ol style={{ paddingLeft: 16, marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <li><strong style={{ color: 'var(--text)' }}>Conventional commit prefix</strong> in title (e.g. <code style={code}>feat(hogql):</code>)</li>
          <li><strong style={{ color: 'var(--text)' }}>GitHub labels</strong></li>
          <li><strong style={{ color: 'var(--text)' }}>Branch name prefix</strong> (e.g. <code style={code}>fix/</code>)</li>
          <li><strong style={{ color: 'var(--text)' }}>Title keywords</strong> (last resort)</li>
        </ol>
        <Table
          headers={['Category', 'Weight']}
          rows={[
            ['Feature / Security', '1.0'],
            ['Performance', '0.9'],
            ['Bug Fix', '0.8'],
            ['Infrastructure', '0.7'],
            ['Refactor', '0.5'],
            ['Documentation', '0.2'],
            ['Chore / Test', '0.1'],
          ]}
        />
        <p style={{ marginTop: 6 }}>Score = <strong style={{ color: 'var(--text)' }}>average category weight × √PR count</strong> (quality × volume). 5 features (avg 1.0 × √5 ≈ 2.2) outscores 50 chores (avg 0.1 × √50 ≈ 0.7).</p>
      </div>
    )
  },
  {
    id: 'effort',
    title: '2. Engineering Effort (20%)',
    color: '#3b82f6',
    content: (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <p>Complexity scored by diff size, capped at 7 to prevent lockfile inflation.</p>
        <Table
          headers={['Bucket', 'Files', 'Lines', 'Points']}
          rows={[
            ['Trivial', '1–2', '< 50', '1'],
            ['Small', '3–5', '< 200', '2'],
            ['Medium', '6–15', '< 500', '4'],
            ['Large', '16–30', '< 1500', '6'],
            ['Very Large', '30+', '1500+', '7 (cap)'],
          ]}
        />
        <p style={{ marginTop: 6 }}>Bucket = <strong style={{ color: 'var(--text)' }}>lower</strong> of file bucket vs. line bucket (prevents lockfile inflation).</p>
        <p>Cross-area multiplier: 2 areas = 1.3×, 3+ areas = 1.5×</p>
      </div>
    )
  },
  {
    id: 'ownership',
    title: '3. Ownership & Critical Areas (20%)',
    color: '#a855f7',
    content: (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <p>Area detection priority: (1) <strong style={{ color: 'var(--text)' }}>file paths</strong> matched against 35-pattern FILE_AREA_MAP (primary), (2) <strong style={{ color: 'var(--text)' }}>commit scope</strong> exact match e.g. <code style={code}>feat(hogql):</code> (fallback when no files), (3) <strong style={{ color: 'var(--text)' }}>General</strong> at 0.5× (default).</p>
        <Table
          headers={['Area', 'Criticality']}
          rows={[
            ['HogQL / Ingestion / Core Models / HogVM', '1.5×'],
            ['Enterprise / API / Data Warehouse / Session Replay', '1.2×'],
            ['Product Features / Frontend Scenes / Workflow', '1.0×'],
            ['Frontend Platform / Toolbar / CLI', '0.8×'],
            ['Docker / Terraform / Scripts / Proto', '0.5×'],
            ['CI/CD / Docs / E2E Tests / Config', '0.3×'],
          ]}
        />
        <p style={{ marginTop: 6 }}><strong style={{ color: 'var(--text)' }}>Primary area</strong> = area with highest <code style={code}>PR count × criticality</code> (not raw count).</p>
        <p>Score = <strong style={{ color: 'var(--text)' }}>Depth</strong> 60% + <strong style={{ color: 'var(--text)' }}>Breadth</strong> 40%</p>
        <p style={{ marginTop: 2, paddingLeft: 8 }}>
          Depth = (primary_area_PRs ÷ total_PRs) × primary_criticality<br />
          Breadth = log1p(all unique areas touched) ÷ log1p(15)
        </p>
      </div>
    )
  },
  {
    id: 'review',
    title: '4. Review & Collaboration (15%)',
    color: '#22c55e',
    content: (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <Table
          headers={['Review type', 'Points']}
          rows={[
            ['Approval (no comment)', '0.5'],
            ['Approval + comment (>50 chars)', '1.0'],
            ['CHANGES_REQUESTED', '1.5'],
            ['Comment only (>100 chars)', '1.0'],
            ['Review on bot PR', '× 0.3'],
            ['Self-review', 'excluded'],
          ]}
        />
        <p style={{ marginTop: 6 }}>Multiplied by: teammate breadth (1.0×–1.5×) × area spread (1.0×–1.4×).</p>
      </div>
    )
  },
  {
    id: 'durability',
    title: '5. Code Durability & Quality (15%)',
    color: '#eab308',
    content: (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <p><strong style={{ color: 'var(--text)' }}>Meaningful categories:</strong> feature, bugfix, performance, infrastructure, security, refactor.</p>
        <p style={{ marginTop: 4 }}><strong style={{ color: 'var(--text)' }}>Meaningful ratio</strong> = meaningful PRs ÷ total PRs.</p>
        <p style={{ marginTop: 4 }}><strong style={{ color: 'var(--text)' }}>Volume factor</strong> = min(√total_PRs ÷ √50, 1.0) - reaches full weight at 50 PRs, capped beyond that.</p>
        <p style={{ marginTop: 4 }}><strong style={{ color: 'var(--text)' }}>Revert detection:</strong> scans PR body for <code style={code}>Reverts #NNNN</code>. Penalizes original author; rewards revert author.</p>
        <p style={{ marginTop: 6 }}>Formula (when reverts exist in dataset):</p>
        <p style={{ paddingLeft: 8, marginTop: 2 }}>
          <code style={code}>quality = stability×0.4 + meaningful_ratio×0.6 + revert_bonus×0.1</code><br />
          <code style={{ ...code, marginTop: 4, display: 'inline-block' }}>score = quality × vol_factor</code>
        </p>
        <p style={{ marginTop: 6 }}>When no reverts in dataset: <code style={code}>score = meaningful_ratio × vol_factor</code></p>
        <p style={{ marginTop: 4 }}>Normalized with plain min-max (no log compression - scores already bounded 0–1).</p>
      </div>
    )
  },
]

export default function Methodology({ open, onToggle, noReverts }) {
  const [expandedSection, setExpandedSection] = useState(null)

  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius)',
      overflow: 'hidden',
    }}>
      {/* Toggle header */}
      <button
        onClick={onToggle}
        style={{
          width: '100%',
          padding: '14px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'none',
          cursor: 'pointer',
          borderBottom: open ? '1px solid var(--border)' : 'none',
        }}
      >
        <div>
          <h3 style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
            Methodology
          </h3>
          <p style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>
            How impact scores are calculated - click to expand
          </p>
        </div>
        <span style={{ color: 'var(--text-muted)', fontSize: 16 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* Summary */}
          <div style={{
            background: 'var(--surface2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px 12px',
            fontSize: 11,
            color: 'var(--text-muted)',
            lineHeight: 1.5,
          }}>
            <strong style={{ color: 'var(--text)' }}>Core principle:</strong> Impact ≠ activity.
            We do NOT measure lines of code, commit count, or PR count as standalone metrics.
            Raw scores are normalized per-dimension (log1p + min-max for dims 1–4; plain min-max for dim 5) then composited with fixed weights.
            {noReverts && <span style={{ color: '#eab308', display: 'block', marginTop: 4 }}>
              ⚠ No reverts detected in this dataset - Dimension 5 uses efficiency ratio only.
            </span>}
          </div>

          {/* Exclusions */}
          <div style={{
            background: 'var(--surface2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 12px',
            fontSize: 11,
            color: 'var(--text-muted)',
          }}>
            <strong style={{ color: 'var(--text)' }}>Excluded:</strong> Bot accounts ([bot], dependabot, renovate,
            github-actions, posthog-bot, graphite-app). Bot-authored PRs excluded from author metrics;
            reviews <em>on</em> bot PRs counted at 0.3×.
          </div>

          {/* Dimension sections */}
          {SECTIONS.map(s => (
            <div key={s.id} style={{
              border: `1px solid ${s.color}33`,
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
            }}>
              <button
                onClick={() => setExpandedSection(expandedSection === s.id ? null : s.id)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  background: `${s.color}11`,
                  cursor: 'pointer',
                  borderBottom: expandedSection === s.id ? `1px solid ${s.color}33` : 'none',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, color: s.color }}>{s.title}</span>
                <span style={{ color: s.color, fontSize: 12 }}>{expandedSection === s.id ? '−' : '+'}</span>
              </button>
              {expandedSection === s.id && (
                <div style={{ padding: '10px 12px' }}>
                  {s.content}
                </div>
              )}
            </div>
          ))}

          {/* Data source */}
          <div style={{ fontSize: 10, color: 'var(--text-dim)', textAlign: 'center', marginTop: 4 }}>
            Data source: GitHub GraphQL API (Pass 1: PR metadata + reviews) + REST API (Pass 2: file paths for top contributors).
            Repository: PostHog/posthog.
          </div>
        </div>
      )}
    </div>
  )
}

function Table({ headers, rows }) {
  return (
    <table style={{
      width: '100%', marginTop: 8, borderCollapse: 'collapse',
      fontSize: 10, lineHeight: 1.5,
    }}>
      <thead>
        <tr>
          {headers.map(h => (
            <th key={h} style={{ textAlign: 'left', color: 'var(--text-dim)', fontWeight: 600, paddingBottom: 3, borderBottom: '1px solid var(--border)' }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j} style={{ padding: '2px 0', color: j === 0 ? 'var(--text-muted)' : 'var(--text)', paddingRight: 12 }}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
