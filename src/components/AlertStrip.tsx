import type { AppAlert } from '../lib/alerts'

type Props = {
  alerts: AppAlert[]
  onLearn?: () => void
  onAutopilot?: () => void
}

export function AlertStrip({ alerts, onLearn, onAutopilot }: Props) {
  if (!alerts.length) return null
  return (
    <ul className="alert-strip" aria-label="Notiser">
      {alerts.map((a) => (
        <li key={a.id} className={`alert-card tone-${a.tone}`}>
          <div>
            <p className="alert-title">{a.title}</p>
            <p className="alert-body">{a.body}</p>
          </div>
          {a.action === 'learn' && onLearn ? (
            <button type="button" className="btn-chip primary-chip" onClick={onLearn}>
              Lär av facit
            </button>
          ) : null}
          {a.action === 'autopilot' && onAutopilot ? (
            <button
              type="button"
              className="btn-chip primary-chip"
              onClick={onAutopilot}
            >
              Bygg kupong
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
