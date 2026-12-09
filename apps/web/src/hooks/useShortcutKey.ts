import { useEffect, useRef } from 'react'

/**
 * `U`, and deliberately not the space bar that was asked for first.
 *
 * Space activates whatever button holds the focus, and the table is a wall of them:
 * bound here it would fire Draw and the call together for anyone who had just
 * clicked Draw - the same missclick the control order in Table.tsx exists to
 * prevent, reached through the keyboard instead. It also scrolls the page, so it
 * would need a preventDefault that fights the chat.
 */
export const CALL_UNO_KEY = 'u'

/**
 * True for anything a player types into. The chat sits on the same screen as the
 * table, so without this every message holding the letter fires the shortcut once
 * per keystroke.
 *
 * `isContentEditable` is read through the attribute as well: jsdom does not
 * implement the property, so the tests would pass against a guard that does
 * nothing in a browser.
 */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.getAttribute('contenteditable') === 'true') return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/**
 * Presses a table control from the keyboard: `U` calls UNO, the draw key draws.
 *
 * `armed` comes from `legalMoves`, so this learns no rule the server did not
 * already send: it presses the control that was on offer, and nothing happens when
 * none was.
 *
 * Every input lives in a ref and the listener attaches once. Putting them in the
 * dependency list would tear the listener down and build it back up on every
 * render of the table, which is every move anybody makes.
 */
export function useShortcutKey(options: {
  key: string
  armed: boolean
  onPress: () => void
}): void {
  const keyRef = useRef(options.key)
  keyRef.current = options.key
  const armedRef = useRef(options.armed)
  armedRef.current = options.armed
  const onPressRef = useRef(options.onPress)
  onPressRef.current = options.onPress

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!armedRef.current) return
      // Leaves Ctrl+U, Cmd+P and the like to the browser.
      if (event.ctrlKey || event.metaKey || event.altKey) return
      // An IME composes a word one keystroke at a time; those are not shortcuts.
      if (event.isComposing) return
      if (event.key.toLowerCase() !== keyRef.current) return
      if (isTyping(event.target)) return
      onPressRef.current()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
