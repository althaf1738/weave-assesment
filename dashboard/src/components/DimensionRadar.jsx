import React from 'react'
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis,
  ResponsiveContainer, Tooltip,
} from 'recharts'
import { DIM_COLORS, dimensions } from '../App'

const SHORT_NAMES = {
  shipped_impact: 'Impact',
  effort: 'Effort',
  ownership: 'Ownership',
  review: 'Review',
  durability: 'Quality',
}

export default function DimensionRadar({ engineer: eng }) {
  const data = dimensions.map(d => ({
    dimension: SHORT_NAMES[d.id],
    score: Math.round(eng.dimensions[d.id].normalized * 100),
    fullName: d.name,
    dimId: d.id,
  }))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Dimension Radar</div>
      <div style={{ width: 260, height: 220 }}>
        <ResponsiveContainer>
          <RadarChart data={data} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
            <PolarGrid stroke="var(--border)" />
            <PolarAngleAxis
              dataKey="dimension"
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            />
            <Radar
              dataKey="score"
              stroke="#f97316"
              fill="#f97316"
              fillOpacity={0.25}
              strokeWidth={2}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.[0]) return null
                const d = payload[0].payload
                return (
                  <div style={{
                    background: 'var(--surface2)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '8px 12px',
                    fontSize: 12,
                  }}>
                    <div style={{ color: DIM_COLORS[d.dimId], fontWeight: 700 }}>{d.fullName}</div>
                    <div style={{ color: 'var(--text)', marginTop: 2 }}>
                      Score: <strong>{d.score}</strong>/100
                    </div>
                  </div>
                )
              }}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      {/* Score legend */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
        {dimensions.map(d => (
          <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%',
              background: DIM_COLORS[d.id], flexShrink: 0,
            }} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: 1 }}>{d.name}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: DIM_COLORS[d.id] }}>
              {Math.round(eng.dimensions[d.id].normalized * 100)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
