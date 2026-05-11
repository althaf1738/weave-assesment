import React, { useState } from 'react'
import { DIM_COLORS, dimensions } from '../App'
import DimensionRadar from './DimensionRadar'

const RANK_COLORS = ['#ffd700', '#c0c0c0', '#cd7f32', '#a78bfa', '#60a5fa']

export default function TopEngineers({ engineers }) {
  const [selected, setSelected] = useState(null)

  return (
    <section>
      <h2 style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 12 }}>
        Top 5 Engineers - Last 90 Days
      </h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12 }}>
        {engineers.map((eng, i) => (
          <EngineerCard
            key={eng.login}
            eng={eng}
            rankColor={RANK_COLORS[i]}
            isSelected={selected === eng.login}
            onSelect={() => setSelected(selected === eng.login ? null : eng.login)}
          />
        ))}
      </div>

      {/* Expanded detail panel */}
      {selected && (() => {
        const eng = engineers.find(e => e.login === selected)
        if (!eng) return null
        return (
          <div style={{
            marginTop: 12,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
            padding: 20,
            display: 'grid',
            gridTemplateColumns: '280px 1fr',
            gap: 24,
          }}>
            <DimensionRadar engineer={eng} />
            <DimensionBreakdown engineer={eng} />
          </div>
        )
      })()}
    </section>
  )
}

function EngineerCard({ eng, rankColor, isSelected, onSelect }) {
  const dims = eng.dimensions
  const totalWeighted = Object.values(dims).reduce((s, d) => s + d.weighted, 0)

  const catEntries = Object.entries(dims.shipped_impact.details || {})
    .filter(([, v]) => v > 0)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3)

  return (
    <button
      onClick={onSelect}
      style={{
        background: isSelected ? 'var(--surface2)' : 'var(--surface)',
        border: `1px solid ${isSelected ? rankColor : 'var(--border)'}`,
        borderRadius: 'var(--radius)',
        padding: '14px',
        textAlign: 'left',
        transition: 'border-color 0.15s, background 0.15s',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {/* Rank + avatar + name */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          width: 22, height: 22,
          borderRadius: '50%',
          background: rankColor + '33',
          border: `2px solid ${rankColor}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 10, fontWeight: 800, color: rankColor, flexShrink: 0,
        }}>{eng.rank}</span>
        <img
          src={eng.avatarUrl}
          alt={eng.login}
          width={32} height={32}
          style={{ borderRadius: '50%', flexShrink: 0, border: '2px solid var(--border)' }}
          onError={e => { e.target.style.display = 'none' }}
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {eng.login}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
            {dims.ownership.details?.primaryArea || 'General'}
          </div>
        </div>
      </div>

      {/* Composite score */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
        <span style={{ fontSize: 28, fontWeight: 800, color: rankColor, lineHeight: 1 }}>
          {eng.compositeScore}
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>/100 impact</span>
      </div>

      {/* Dimension score bars */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {dimensions.map(d => {
          const dim = dims[d.id]
          const pct = Math.round(dim.normalized * 100)
          return (
            <div key={d.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{d.name.split(' ')[0]}</span>
                <span style={{ fontSize: 10, fontWeight: 600, color: DIM_COLORS[d.id] }}>{pct}</span>
              </div>
              <div style={{ height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden' }}>
                <div style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: DIM_COLORS[d.id],
                  borderRadius: 2,
                  transition: 'width 0.4s ease',
                }} />
              </div>
            </div>
          )
        })}
      </div>

      {/* Key stats */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <StatChip label="PRs" value={eng.totalPRs} />
        <StatChip label="Reviews" value={eng.totalReviews} />
        <StatChip label="Areas" value={dims.ownership.details?.areasCount || '—'} />
      </div>

      {/* Category breakdown */}
      {catEntries.length > 0 && (
        <div style={{ fontSize: 10, color: 'var(--text-dim)', lineHeight: 1.4 }}>
          {catEntries.map(([cat, count]) => (
            <span key={cat} style={{ marginRight: 6 }}>
              <span style={{ color: 'var(--text-muted)' }}>{count}</span> {capitalize(cat)}
            </span>
          ))}
        </div>
      )}

      <div style={{ fontSize: 10, color: isSelected ? rankColor : 'var(--text-dim)', marginTop: -4 }}>
        {isSelected ? '▲ Hide detail' : '▼ Show radar'}
      </div>
    </button>
  )
}

// ── Breakdown helpers ──────────────────────────────────────────────────────────

const DIM_WHAT = {
  shipped_impact: "Category-weighted value of merged PRs - features and security count most, chores count least.",
  effort: "Diff complexity per PR (files + lines bucketed, lockfiles ignored) with a multiplier for cross-area changes.",
  ownership: "Depth in critical systems × breadth of areas touched - who owns the hard, high-stakes code.",
  review: "Quality-weighted code reviews: CHANGES_REQUESTED > detailed approval > rubber-stamp, scaled by teammate and area diversity.",
  durability: "Ratio of meaningful PRs (features, fixes, refactors) minus penalty for reverted code.",
}

const CAT_WEIGHTS = {
  feature: 1.0, security: 1.0, performance: 0.9, bugfix: 0.8,
  infrastructure: 0.7, refactor: 0.5, uncategorized: 0.4, documentation: 0.2, chore: 0.1,
}

const BUCKET_PTS = { very_large: 7, large: 6, medium: 4, small: 2, trivial: 1 }

function isCleanArea(name) {
  return !name.match(/[A-Za-z]\/[A-Za-z]/)
}

function MiniBar({ pct, color }) {
  return (
    <div style={{ flex: 1, height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden', minWidth: 36 }}>
      <div style={{ width: `${Math.min(pct, 100)}%`, height: '100%', background: color, borderRadius: 2, transition: 'width 0.3s' }} />
    </div>
  )
}

function BarRow({ label, value, total, color, note }) {
  const pct = total > 0 ? (value / total) * 100 : 0
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
      <span style={{ fontSize: 10, color: 'var(--text-muted)', width: 138, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <MiniBar pct={pct} color={color} />
      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text)', width: 24, textAlign: 'right', flexShrink: 0 }}>{value}</span>
      {note && <span style={{ fontSize: 9, color: 'var(--text-dim)', flexShrink: 0 }}>{note}</span>}
    </div>
  )
}

function Divider() {
  return <div style={{ borderTop: '1px solid var(--border)', margin: '6px 0' }} />
}

function StatLine({ children }) {
  return <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.6 }}>{children}</div>
}

function Insight({ text, warn }) {
  return (
    <div style={{
      marginTop: 8, padding: '5px 8px',
      background: warn ? '#f9731611' : 'var(--border)',
      borderLeft: `2px solid ${warn ? '#f97316' : 'var(--text-dim)'}`,
      borderRadius: '0 4px 4px 0',
      fontSize: 10, color: warn ? '#fb923c' : 'var(--text-muted)',
      lineHeight: 1.4,
    }}>
      {text}
    </div>
  )
}

function generateInsight(dimId, dim, det, eng) {
  const totalPRs = eng.totalPRs
  if (dimId === 'shipped_impact') {
    const avgQ = Object.entries(det).filter(([k]) => CAT_WEIGHTS[k]).reduce((s, [k, v]) => s + CAT_WEIGHTS[k] * v, 0) / (totalPRs || 1)
    const highVal = (det.feature || 0) + (det.security || 0) + (det.performance || 0) + (det.bugfix || 0)
    const hvPct = Math.round(highVal / (totalPRs || 1) * 100)
    if (hvPct > 70) return { text: `${hvPct}% high-value PRs (features, fixes, perf). Avg category weight ${avgQ.toFixed(2)}/PR.` }
    if (avgQ < 0.4) return { text: `Avg weight ${avgQ.toFixed(2)}/PR - primarily maintenance. Consider the team role context.`, warn: true }
    return { text: `Balanced output. Avg category weight ${avgQ.toFixed(2)}/PR across ${totalPRs} PRs.` }
  }
  if (dimId === 'effort') {
    const avg = Object.entries(BUCKET_PTS).reduce((s, [b, pts]) => s + pts * (det[b] || 0), 0) / (totalPRs || 1)
    const complex = (det.very_large || 0) + (det.large || 0)
    const cxPct = Math.round(complex / (totalPRs || 1) * 100)
    if (cxPct > 30) return { text: `${cxPct}% large/very-large PRs - consistently high-complexity work. Avg ${avg.toFixed(1)} pts/PR.` }
    if ((det.crossAreaPRs || 0) > totalPRs * 0.3) return { text: `${det.crossAreaPRs} PRs touch multiple areas (${Math.round(det.crossAreaPRs/totalPRs*100)}%) - cross-area multiplier applies.` }
    return { text: `Avg complexity ${avg.toFixed(1)} pts/PR. Most PRs are focused and medium-sized.` }
  }
  if (dimId === 'ownership') {
    const conc = (det.primaryAreaPRs || 0) / (totalPRs || 1)
    if (conc > 0.6) return { text: `Deep specialist - ${Math.round(conc*100)}% of PRs in ${det.primaryArea}.` }
    if ((det.areasCount || 0) > 8) return { text: `Broad contributor across ${det.areasCount} areas - generalist with wide system knowledge.` }
    return { text: `${det.primaryAreaPRs} PRs in primary area (${Math.round(conc*100)}%), spread across ${det.areasCount} total areas.` }
  }
  if (dimId === 'review') {
    const total = det.prsReviewed || 0
    if (total === 0) return { text: 'No review activity detected in this dataset.', warn: true }
    if ((det.changesRequested || 0) === 0) return { text: `All ${total} reviews were approvals - may indicate lightweight or rubber-stamp reviewing.`, warn: true }
    const crPct = Math.round((det.changesRequested || 0) / total * 100)
    if (crPct > 25) return { text: `Active gatekeeper - requested changes on ${crPct}% of reviews.` }
    return { text: `Reviewed ${total} PRs across ${det.uniqueAuthorsReviewed} teammates in ${det.areasReviewed} product areas.` }
  }
  if (dimId === 'durability') {
    const meaningful = Math.round(det.meaningfulPRRatio * 100)
    if ((det.revertedPRs || 0) > 0) return { text: `${det.revertedPRs} PR(s) reverted by teammates - some instability in shipped code.`, warn: true }
    if (meaningful > 75) return { text: `${meaningful}% meaningful PRs - high-signal output with minimal noise.` }
    return { text: `${meaningful}% meaningful. ${det.revertAuthored > 0 ? `Caught ${det.revertAuthored} bad merge(s) by reverting.` : 'No reverts detected.'}` }
  }
  return { text: '' }
}

// ── Per-dimension breakdown panels ────────────────────────────────────────────

function Dim1Breakdown({ det, totalPRs, color }) {
  const cats = Object.entries(det).filter(([k, v]) => CAT_WEIGHTS[k] && v > 0).sort(([, a], [, b]) => b - a)
  const avgQ = cats.reduce((s, [k, v]) => s + CAT_WEIGHTS[k] * v, 0) / (totalPRs || 1)
  return (
    <div>
      {cats.map(([cat, count]) => (
        <BarRow key={cat} label={`${capitalize(cat)} (${CAT_WEIGHTS[cat]}×)`} value={count} total={totalPRs} color={color} />
      ))}
      <Divider />
      <StatLine>Avg quality: <span style={{ color: 'var(--text)', fontWeight: 600 }}>{avgQ.toFixed(2)}</span> per PR</StatLine>
    </div>
  )
}

function Dim2Breakdown({ det, totalPRs, color }) {
  const buckets = ['very_large', 'large', 'medium', 'small', 'trivial']
  const avg = buckets.reduce((s, b) => s + BUCKET_PTS[b] * (det[b] || 0), 0) / (totalPRs || 1)
  return (
    <div>
      {buckets.filter(b => det[b] > 0).map(b => (
        <BarRow key={b} label={`${capitalize(b)} (${BUCKET_PTS[b]} pts)`} value={det[b]} total={totalPRs} color={color} />
      ))}
      {(det.crossAreaPRs || 0) > 0 && (
        <StatLine><span style={{ color: 'var(--text)', fontWeight: 600 }}>{det.crossAreaPRs}</span> cross-area PRs (+1.3–1.5× multiplier)</StatLine>
      )}
      <Divider />
      <StatLine>Avg complexity: <span style={{ color: 'var(--text)', fontWeight: 600 }}>{avg.toFixed(1)}</span> pts/PR</StatLine>
    </div>
  )
}

function Dim3Breakdown({ det, totalPRs, color }) {
  const breakdown = det.areaBreakdown || {}
  const clean = Object.entries(breakdown).filter(([n]) => isCleanArea(n)).sort(([, a], [, b]) => b - a)
  const shown = clean.slice(0, 4)
  const hiddenCount = Object.keys(breakdown).length - shown.length
  return (
    <div>
      <StatLine style={{ marginBottom: 6 }}>
        Primary: <span style={{ color, fontWeight: 700 }}>{det.primaryArea}</span>
        <span style={{ color: 'var(--text-dim)', marginLeft: 4 }}>({det.primaryAreaPRs} PRs)</span>
      </StatLine>
      <div style={{ marginTop: 6 }}>
        {shown.map(([area, count]) => (
          <BarRow key={area} label={area} value={count} total={totalPRs} color={color} />
        ))}
      </div>
      {hiddenCount > 0 && <StatLine>+{hiddenCount} other areas</StatLine>}
      <Divider />
      <StatLine><span style={{ color: 'var(--text)', fontWeight: 600 }}>{det.areasCount}</span> distinct areas touched total</StatLine>
    </div>
  )
}

function Dim4Breakdown({ det, color }) {
  const total = det.prsReviewed || 0
  const avgQ = total > 0
    ? ((det.changesRequested || 0) * 1.5 + (det.approvals || 0) * 0.75 + (det.commentOnly || 0) * 1.0) / total
    : 0
  const allApprovals = total > 0 && (det.changesRequested || 0) === 0
  return (
    <div>
      <BarRow label="Approvals" value={det.approvals || 0} total={total} color={color} />
      <BarRow label="Changes requested (1.5×)" value={det.changesRequested || 0} total={total} color={color} />
      <BarRow label="Comment-only (1.0×)" value={det.commentOnly || 0} total={total} color={color} />
      {allApprovals && (
        <div style={{ fontSize: 10, color: '#f97316', marginTop: 4 }}>
          ⚠ All reviews were approvals - may indicate lightweight reviewing
        </div>
      )}
      <Divider />
      <StatLine>
        <span style={{ color: 'var(--text)', fontWeight: 600 }}>{total}</span> PRs · <span style={{ color: 'var(--text)', fontWeight: 600 }}>{det.uniqueAuthorsReviewed}</span> teammates · avg quality <span style={{ color: 'var(--text)', fontWeight: 600 }}>{avgQ.toFixed(2)}</span>
      </StatLine>
    </div>
  )
}

function Dim5Breakdown({ det, eng, color }) {
  const totalPRs = eng.totalPRs
  const shipped = eng.dimensions.shipped_impact.details || {}
  const noise = (shipped.chore || 0) + (shipped.documentation || 0)
  const noisePct = Math.round(noise / (totalPRs || 1) * 100)
  const meaningful = Math.round(det.meaningfulPRRatio * 100)
  const meaningfulCount = Math.round(det.meaningfulPRRatio * totalPRs)
  const stability = det.revertedPRs > 0 ? Math.round((1 - det.revertedPRs / totalPRs) * 100) : 100
  return (
    <div>
      <BarRow label={`Meaningful (feat/fix/refactor)`} value={meaningfulCount} total={totalPRs} color={color} note={`${meaningful}%`} />
      <BarRow label="Noise (chore + docs)" value={noise} total={totalPRs} color="#4b5563" note={`${noisePct}%`} />
      <Divider />
      <StatLine>
        Stability: <span style={{ color: det.revertedPRs > 0 ? '#f97316' : 'var(--text)', fontWeight: 600 }}>{stability}%</span>
        &nbsp;· Reverted: <span style={{ color: det.revertedPRs > 0 ? '#f97316' : 'var(--text)', fontWeight: 600 }}>{det.revertedPRs}</span>
        {(det.revertAuthored || 0) > 0 && <>&nbsp;· Caught bad merges: <span style={{ color, fontWeight: 600 }}>{det.revertAuthored}</span></>}
      </StatLine>
    </div>
  )
}

// ── Main breakdown container ───────────────────────────────────────────────────

function DimensionBreakdown({ engineer: eng }) {
  const dims = eng.dimensions
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
      {dimensions.map(d => {
        const dim = dims[d.id]
        const det = dim.details || {}
        const color = DIM_COLORS[d.id]
        const insight = generateInsight(d.id, dim, det, eng)
        return (
          <div key={d.id} style={{
            background: 'var(--surface2)',
            border: `1px solid ${color}33`,
            borderRadius: 'var(--radius-sm)',
            padding: '12px 14px',
          }}>
            {/* Header: name + score */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color }}>{d.name}</span>
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>
                {Math.round(dim.normalized * 100)}<span style={{ fontSize: 10, color: 'var(--text-dim)', fontWeight: 400 }}>/100</span>
              </span>
            </div>
            {/* What this measures */}
            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginBottom: 10, lineHeight: 1.4, fontStyle: 'italic' }}>
              {DIM_WHAT[d.id]}
            </div>
            {/* Data breakdown */}
            {d.id === 'shipped_impact' && <Dim1Breakdown det={det} totalPRs={eng.totalPRs} color={color} />}
            {d.id === 'effort'         && <Dim2Breakdown det={det} totalPRs={eng.totalPRs} color={color} />}
            {d.id === 'ownership'      && <Dim3Breakdown det={det} totalPRs={eng.totalPRs} color={color} />}
            {d.id === 'review'         && <Dim4Breakdown det={det} color={color} />}
            {d.id === 'durability'     && <Dim5Breakdown det={det} eng={eng} color={color} />}
            {/* One-line insight */}
            {insight.text && <Insight text={insight.text} warn={insight.warn} />}
          </div>
        )
      })}
    </div>
  )
}

function StatChip({ label, value }) {
  return (
    <span style={{
      background: 'var(--surface2)',
      border: '1px solid var(--border)',
      borderRadius: 4,
      padding: '2px 6px',
      fontSize: 10,
      color: 'var(--text-muted)',
    }}>
      <span style={{ color: 'var(--text)', fontWeight: 600 }}>{value}</span> {label}
    </span>
  )
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')
}
