import type { TipDecision } from '../lib/types'

type Props = {
  spikar: number
  halv: number
  hel: number
  rows: number
  memoryHits: number
  saved: boolean
  autopilotBusy?: boolean
  autopilotFlash?: string | null
  onAutopilot: () => void
  onSave: () => void
  onOpenMemory: () => void
  onOpenStats: () => void
  onOpenReduce: () => void
  onOpenDagens: () => void
}

export function CouponDock({
  spikar,
  halv,
  hel,
  rows,
  memoryHits,
  saved,
  autopilotBusy,
  autopilotFlash,
  onAutopilot,
  onSave,
  onOpenMemory,
  onOpenStats,
  onOpenReduce,
  onOpenDagens,
}: Props) {
  return (
    <footer className="dock">
      {autopilotFlash ? (
        <p className="dock-flash" role="status">
          {autopilotFlash}
        </p>
      ) : (
        <div className="dock-stats">
          <span>
            {spikar} spik · {halv} halv · {hel} hel
          </span>
          <span>
            {rows.toLocaleString('sv-SE')} rader · minne {memoryHits}
          </span>
        </div>
      )}
      <div className="dock-actions">
        <button
          type="button"
          className="btn-primary"
          onClick={onAutopilot}
          disabled={autopilotBusy}
        >
          {autopilotBusy ? 'Bygger…' : 'Bygg kupong'}
        </button>
        <button type="button" className="btn-secondary" onClick={onSave}>
          {saved ? 'Sparad ✓' : 'Spara'}
        </button>
      </div>
      <div className="dock-links">
        <button type="button" className="linkish" onClick={onOpenDagens}>
          Dagens matcher
        </button>
        <button type="button" className="linkish" onClick={onOpenReduce}>
          Vikter
        </button>
        <button type="button" className="linkish" onClick={onOpenMemory}>
          Minne
        </button>
        <button type="button" className="linkish" onClick={onOpenStats}>
          Statistik
        </button>
      </div>
    </footer>
  )
}

export function kindCounts(decisions: TipDecision[]) {
  return {
    spikar: decisions.filter((d) => d.kind === 'spik').length,
    halv: decisions.filter((d) => d.kind === 'halvgardering').length,
    hel: decisions.filter((d) => d.kind === 'helgardering').length,
  }
}
