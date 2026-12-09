import { useCountdown } from '../hooks/useCountdown.js'
import { useMessages } from '../i18n/index.js'

/* Owns the one-per-tick state so the rest of the Table does not re-render with it. */
export function TurnCountdown({ deadline, myTurn }: { deadline: number | null; myTurn: boolean }) {
  const t = useMessages()
  const secondsLeft = useCountdown(deadline)
  if (secondsLeft === null) return null
  return (
    /* A live region so the number is announced as it falls, and urgent
       only at the end - a polite update every second would queue up
       behind itself in a screen reader. */
    <p
      className={secondsLeft <= 3 ? 'turn-clock turn-clock-urgent' : 'turn-clock'}
      role="status"
      aria-live={secondsLeft <= 3 ? 'assertive' : 'off'}
    >
      <span className="turn-clock-number">{secondsLeft}</span>
      <span className="turn-clock-label">
        {myTurn ? t.table.secondsToPlay : t.table.secondsLeft}
      </span>
    </p>
  )
}
