import React, { useState } from 'react'
import dashboardData from './data.json'
import TopEngineers from './components/TopEngineers'
import TeamOverview from './components/TeamOverview'
import Methodology from './components/Methodology'

const { metadata, teamStats, dimensions, topEngineers, allEngineers } = dashboardData

const DIM_COLORS = {
  shipped_impact: '#f97316',
  effort: '#3b82f6',
  ownership: '#a855f7',
  review: '#22c55e',
  durability: '#eab308',
}

function formatDate(str) {
  return new Date(str).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export { DIM_COLORS, dimensions }

export default function App() {
  const [methodologyOpen, setMethodologyOpen] = useState(false)

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      background: 'var(--bg)',
    }}>
      {/* ── Header ─────────────────────────────────────────────── */}
      <header style={{
        background: 'linear-gradient(135deg, #1a0a00 0%, #0f1117 60%)',
        borderBottom: '1px solid var(--border)',
        padding: '16px 28px',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
              <span style={{
                background: 'var(--accent)',
                color: '#fff',
                fontWeight: 700,
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 4,
                letterSpacing: 1,
              }}>POSTHOG</span>
              <h1 style={{ fontSize: 20, fontWeight: 700, color: '#fff', letterSpacing: '-0.3px' }}>
                Engineering Impact Dashboard
              </h1>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              Multi-dimensional impact scoring - not lines of code, not PR count
            </p>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <Stat label="Date Range" value={`${formatDate(metadata.dateRange.start)} - ${formatDate(metadata.dateRange.end)}`} />
            <Stat label="PRs Analyzed" value={metadata.totalPRs.toLocaleString()} />
            <Stat label="Engineers" value={metadata.totalEngineers.toLocaleString()} />
            <Stat label="Bots Excluded" value={metadata.botPRsExcluded.toLocaleString()} />
          </div>
        </div>
      </header>

      {/* ── Main ───────────────────────────────────────────────── */}
      <main style={{ flex: 1, padding: '20px 28px', overflow: 'auto' }}>
        {/* Dimension legend */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
          {dimensions.map(d => (
            <span key={d.id} className="dim-badge" style={{
              background: DIM_COLORS[d.id] + '22',
              color: DIM_COLORS[d.id],
              border: `1px solid ${DIM_COLORS[d.id]}44`,
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: DIM_COLORS[d.id], display: 'inline-block' }} />
              {d.name} ({Math.round(d.weight * 100)}%)
            </span>
          ))}
        </div>

        {/* Top Engineers — main section */}
        <TopEngineers engineers={topEngineers} />

        {/* Bottom row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 16 }}>
          <TeamOverview stats={teamStats} allEngineers={allEngineers} topEngineers={topEngineers} />
          <Methodology
            open={methodologyOpen}
            onToggle={() => setMethodologyOpen(o => !o)}
            noReverts={metadata.noRevertsInDataset}
          />
        </div>
      </main>
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div style={{ fontSize: 11, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginTop: 1 }}>{value}</div>
    </div>
  )
}
