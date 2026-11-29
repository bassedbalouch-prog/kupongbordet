import type { TipDecision } from '../lib/types'

type Props = {
  spikar: number
  halv: number
  hel: number
  rows: number
  memoryHits: number
  saved: boolean
  onApply: () => void
  onSave: () => void
  onOpenMemory: () => void
  onOpenStats: () => void
  onOpenReduce: () => void
}

export function CouponDock({
  spikar,
  halv,
  hel,
  rows,
  memoryHits,
  saved,
  onApply,
  onSave,
  onOpenMemory,
  onOpenStats,
  onOpenReduce,
}: Props) {
  return (
    <footer className="dock">
      <div className="dock-stats">
        <span>
          {spikar} spik · {halv} halv · {hel} hel
        </span>
        <span>
          {rows.toLocaleString('sv-SE')} rader · minne påverkade {memoryHits}
        </span>
      </div>
      <div className="dock-actions">
        <button type="button" className="btn-primary" onClick={onApply}>
          Föreslå igen
        </button>
        <button type="button" className="btn-secondary" onClick={onSave}>
          {saved ? 'Sparad ✓' : 'Spara kupong'}
        </button>
      </div>
      <div className="dock-links">
        <button type="button" className="linkish" onClick={onOpenReduce}>
          Reducera fritt
        </button>
        <button type="button" className="linkish" onClick={onOpenMemory}>
          Minne
        </button>
        <button type="button" className="linkish" onClick={onOpenStats}>
          Träffstatistik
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
