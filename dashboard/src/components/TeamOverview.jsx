import React from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'

const CAT_COLORS = {
  feature: '#f97316',
  bugfix: '#ef4444',
  performance: '#3b82f6',
  infrastructure: '#6366f1',
  security: '#ec4899',
  refactor: '#a855f7',
  documentation: '#8b90a8',
  chore: '#4b5563',
  uncategorized: '#374151',
}

export default function TeamOverview({ stats, allEngineers, topEngineers }) {
  const catData = Object.entries(stats.prsByCategory || {})
    .filter(([, v]) => v > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([cat, count]) => ({ cat: capitalize(cat), count, color: CAT_COLORS[cat] || '#6b7280' }))

  const topLogins = new Set(topEngineers.map(e => e.login))
  const top5TotalPRs = topEngineers.reduce((s, e) => s + e.totalPRs, 0)
  const top5AvgPRs = Math.round(top5TotalPRs / 5)
  const overallAvg = stats.averagePRsPerEngineer

  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius)',
      padding: 16,
      display: 'flex',
      flexDirection: 'column',
      gap: 14,
    }}>
      <h3 style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.8 }}>
        Team Context
      </h3>

      {/* Stats row */}
      <div style={{ display: 'flex', gap: 16 }}>
        <MiniStat label="Total Reviews" value={stats.totalReviews?.toLocaleString()} />
        <MiniStat label="Avg PRs/Eng" value={stats.averagePRsPerEngineer} />
        <MiniStat label="Reverts" value={stats.revertsDetected} />
      </div>

      {/* Category bar chart */}
      <div>
        <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 6 }}>PRs by Category</div>
        <div style={{ height: 120 }}>
          <ResponsiveContainer>
            <BarChart data={catData} margin={{ top: 0, right: 4, bottom: 0, left: -20 }}>
              <XAxis dataKey="cat" tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.[0]) return null
                  return (
                    <div style={{
                      background: 'var(--surface2)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '6px 10px',
                      fontSize: 12,
                    }}>
                      <span style={{ color: 'var(--text)' }}>{payload[0].payload.cat}: </span>
                      <strong style={{ color: payload[0].payload.color }}>{payload[0].value.toLocaleString()}</strong>
                    </div>
                  )
                }}
                cursor={{ fill: '#ffffff08' }}
              />
              <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                {catData.map((entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Distribution context */}
      <div style={{
        background: 'var(--surface2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        padding: '8px 12px',
        fontSize: 11,
        color: 'var(--text-muted)',
        lineHeight: 1.5,
      }}>
        <span style={{ color: 'var(--text)', fontWeight: 600 }}>Impact ≠ Volume</span>
        {' '}Top 5 avg <strong style={{ color: '#f97316' }}>{top5AvgPRs} PRs</strong> vs.
        team avg <strong style={{ color: 'var(--text)' }}>{overallAvg} PRs</strong>.
        Rankings driven by work quality, ownership of critical systems, and collaboration - not PR count.
      </div>
    </div>
  )
}

function MiniStat({ label, value }) {
  return (
    <div style={{
      background: 'var(--surface2)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius-sm)',
      padding: '8px 12px',
      flex: 1,
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{value ?? '—'}</div>
      <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 1 }}>{label}</div>
    </div>
  )
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
