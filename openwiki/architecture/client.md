# The client

React and Vite, in `apps/web`. It renders whatever the server pushed and emits
intents. There is no client-side navigation state that could fall out of step with
the game: `App.tsx` picks a screen from `state.connection` and what the server sent.

## The one seam that matters

`useGameSocket` returns `{ state, actions }`. Everything below - `Table`, `Hand`,
`GameOver`, the effect and sound hooks - depends on that shape and nothing else.

It also returns `socketRef`, which is the one exception and is not part of that seam.
[Voice chat](voice-chat.md) has to ride the same socket, because the server resolves a
voice member through that socket's presence, and the socket is created inside an effect
so a ref is the only stable thing to hand out. Nothing else reads it.

That is what would make offline play cheap: a second hook returning the same shape,
backed by the engine running in the tab. See
`docs/superpowers/specs/2026-08-09-bot-and-offline-analysis.md`.

## Layers, and why they are split

**`lib/` is pure.** Decisions live here as functions with no React in them:
`sounds.ts` decides which cue an event deserves, `play-effects.ts` which flourish,
`sort-hand.ts` how to order a hand, `describe-event.ts` what the log says,
`card-themes.ts` what a card face looks like. All are unit-tested without a browser.

**`hooks/` owns bookkeeping.** `useTableEffects` and `useTableSounds` both track
"what have I already reacted to", which is subtler than it sounds: a reconnect
arrives with the whole feed backlog at once, and replaying it would produce a storm
of animations and a minute of sound. Both start their high-water mark at whatever
is already on screen.

**`components/` and `screens/` render.** `PlayEffects` is deliberately presentational
and `aria-hidden`, because every fact it dramatises also appears in the accessible
log.

Note the two hooks read different sources on purpose. Effects read the **view**,
because a wild's burst needs the colour that was chosen and the feed may not have
caught up. Sound reads the **feed**, because a cue only needs the card's kind. That
asymmetry is intentional; do not "fix" it.

## The lobby owns the table configuration

`Home.tsx` collects a name and a game code. Everything about the table - the goal, the
pace, the four rules, and the points table in full - is in `Lobby.tsx`, where the host
adjusts it while waiting and everybody about to play can read it. `Home` used to carry 21
controls and 2.42 phone screens with the game-code field last, which is the wrong order
for a screen most people arrive at in order to join - on three players, two are joining.
It is now 10 controls and 1.25 screens at 390 × 844, with the code field at y=391
instead of below the fold.

The rule explanations sit behind a per-rule disclosure, because four paragraphs on
permanent display is what made the home screen a wall of text, and in the lobby the
reader has already chosen to look. The points table is the exception and is shown in
full: the host is choosing a points target two panels up, and "how many rounds does
500 take" is what those numbers answer.

Three constraints hold that in place:

- **One component for both modes.** `TableRulesPanel` holds the rule list, its labels and
  its explanations, and is rendered for the host and for a guest. A second read-only copy
  passes every test the day it is written and then goes stale - a fifth rule added to the
  host's switches and forgotten in the guest's would leave half the table reading a game
  nobody is playing, and no type checker can see it. Its own test asserts the two modes
  agree on the rules, the labels and the order, which is the property a drifted copy
  breaks; a copy still character-identical to the original is behaviourally undetectable
  and the test says so rather than pretending otherwise.
- **Read-only is the absence of a control, not a disabled one.** `onChange` being absent
  is what decides, so a guest's panel renders no input at all and there is nothing for a
  stray event to reach. A greyed checkbox would also tell a guest "you could change this,
  but not now", which is false, and it drops out of the tab order on the one surface where
  reading is the whole point.
- **Every control renders from the lobby view**, never from local state, so a change the
  server refuses reverts itself instead of leaving the screen disagreeing with the table.
  The only state held locally is what the wire cannot carry: the inactive goal variant's
  number, and the seconds to restore when Blazing is switched back on. The visible cost is
  one round trip before a switch moves. Playwright's `.check()` will not tolerate that and
  the specs use `.click()` - the shorthand failing is this design showing through.

Whether the host's controls appear at all is `lobby.configurable`, which the server derives
from the match having begun. It is presentation; the server checks the same condition again
when the event arrives.

Configuring the table is the lobby's job, but **stating what it plays by is also the
table's**. `RulesInPlay` renders a strip at the foot of the opponents rail from `view.rules`, which is why that
field is on `PlayerView` and not only on `LobbyView` - see
[Server authority](server-authority.md#changing-things-here). It shows **all four rules
always, with their state**, and the first attempt did the opposite: only the unusual ones,
on the argument that a strip repeating itself every game becomes noise. The argument is
sound and the design still failed, for a reason worth keeping - an ordinary table then
rendered nothing, and nothing is indistinguishable from a feature that was never deployed.
The person who asked for it looked at a table and could not tell. A confirmation that costs
one row is worth more than a row saved. State is carried by the word, not the tick: the
mark is `aria-hidden` and each chip carries an on/off word in a visually-hidden span, the
same reason the card faces carry shape tokens.

Bots follow the same rule, **no rules in the client**. On each lobby seat `Lobby.tsx` renders
what the view says: a "Bot" tag and the level for a bot seat, and for the host a level
selector and a Remove button on it, plus an "Add a bot" control with its own level selector
on the empty seats. Each one only emits `room:addBot`, `room:setBotLevel` or `room:removeBot`
and waits for `room:state`; whether the table is full, or a joiner replaced a bot, is the
server's call. At the table, `Seat.tsx` shows the "Bot" tag with the level for a bot, and a
"Bot playing" note on a human's seat while a stand-in plays it. `botTookOver` is an ordinary
event, described in the feed like any other. See [Bots](bots.md).

Card theme and language stayed on the home screen, because they are not table
configuration - see below.

## Playable and unplayable, told by elevation

A playable card sits 10px above the row and casts a hard shadow. An unplayable one lies
flat, casts none, and is faded to `opacity: 0.71`. Three channels, and the fade is the
one with a hard limit.

That is the correction to `opacity: 0.34` on the whole button, which was the only channel
and faded the pigment and the numeral together. Measured with `lib/contrast.ts` against
the ground each theme actually paints:

| Pigment | Playable | Faded at 0.34 |
| ------- | -------- | ------------- |
| Red     | 4.42:1   | 1.67:1        |
| Green   | 5.44:1   | 1.53:1        |
| Blue    | 5.20:1   | 1.66:1        |
| Yellow  | 10.05:1  | 1.85:1        |

The floor for large text is 3:1, and 4.5:1 is unreachable at any opacity below 1. So the
fade sits at its own floor: **0.71** puts the worst pigment at exactly 3.01:1 on the light
ground and 3.28:1 on the dark. 0.65 drops red to 2.74:1 and green to 2.76:1. Do not lower
it - more separation than this has to come from a channel other than opacity.

One value for both themes, where there used to be two. At this depth the ground barely
moves the result, and a single rule cannot drift apart from its twin.

Two things fall out of elevation that the fade got wrong:

- When it is not your turn every card is unplayable, so the whole row lies flat. It is
  still faded, which costs nothing: the row is uniform either way, and the elevation is
  what carries the comparison when there is one to make.
- Under `prefers-reduced-motion` the hover returns to the **resting lift**, not to
  `transform: none`. The lift is state, not motion; only the extra travel under the
  cursor is.

In dark mode the shadow is cream at 22% rather than ink - there is nothing darker than a
near-black ground, so a raised card is rim-lit. Same inversion the hover shadow already
used.

`e2e/layout.spec.ts` drives a game to a hand holding both kinds and asserts that a
playable card is never faded, that an unplayable one is faded but never past 0.71, that
the playable ones sit higher, and that only they carry a shadow.

## Whose turn it is, and who is next

Two questions, answered in one place - the middle of the table, beside the discard.

**Whose turn** is told by shape, not by wording. Your own turn is a slab of ink with
the words knocked out of it (`.turn-headline-mine`); somebody else's is bare dimmed
text behind that seat's colour block. "Your move" set in the same type as "Ben to
play" was the previous version, and players read the wrong one - two states told
apart only by which words they contain have to be read before they can be told
apart. In ink rather than a fifth colour, for the reason the plates give: the four
pigments mean the four suits.

**The slab is on an inline box inside the heading, not on the heading.** Two earlier
attempts are the reason:

- On the heading as a block it ran the full width of the centre column, because a flex
  item stretches and `display: inline-block` does nothing about that.
- Pinned with `align-self: flex-start` it hugged - until the phrase wrapped. "À toi de
  jouer" is four pixels too wide for `.turn-block` at a desktop width, so it wrapped
  immediately and the slab became a rectangle the width of the block with two lines
  inside it.

An inline box with `box-decoration-break: clone` paints **one slab per line**, each
hugging its own words, so the French phrase reads as two stacked bars rather than as a
banner. `.turn-headline-mine` carries a `line-height` of 1.34 to stack them without
overlap - the 0.92 every heading here inherits both overlapped them and cropped the
accent off a capital À.

That is what makes `yourMove`'s length a question of taste rather than of layout. The one
hard rule on it is that it may not contain "your turn" / "à toi" - that is `yourTurn`, on
the same screen, and a second copy makes every selector for it ambiguous.

The lit ring around the south bar (`.south-live`) says the same thing a second time,
around the cards you are about to touch, because that is where the eyes are once a
game gets going. It is drawn on a `::after` over the hand, so it carries
`pointer-events: none` - without it the ring eats every card click.

**Who is next** comes from `view.turnOrder` and renders in `TurnOrder.tsx`. The
opponents rail cannot answer it: the rail is in seat order and it never contains the
reader, who is very often the one up next. The heading is "Up next" and never "next
player" - the order is the seating, and a skip, a reverse, a +2 or a 7/0 rewrites it
the moment it is played.

The queue puts a player's name on screen twice, once in the rail and once here. That
broke an `e2e` selector and a unit test the first time - both now scope to
`.seat-name`. Any assertion on a player's name has to say which of the two it means.

Both states are measured in a real browser in `e2e/layout.spec.ts`: that the slab is
actually filled and the bare headline is not, that it hugs its words rather than
filling `.turn-block`, that its line height leaves room for an accented capital, that
the queue is laid out under the headline it answers, and that a click on a card still
reaches the card.

The width assertions are worth reading before adding another, because both of them first
passed on the layout they exist to catch:

- Comparing the slab with `.table-centre` passed on the banner. A stretched slab is only
  about half that box, because `.turn-block` sits beside the piles inside it. Measure
  against the box the element is a child of.
- `getBoundingClientRect` unions every line box, so a wrapped inline reports its
  container's width. `widestLine` in that spec reads `getClientRects` and takes the widest
  line instead.

And the French phrase gets its own test. It is the longest string either catalogue holds
and the one that wrapped, so the geometry that lets it be used is asserted rather than
assumed.

## Three ways to call UNO

The button, [the shout](voice-chat.md#shouting-uno-calls-it), and the `U` key
(`hooks/useShortcutKey.ts`). They differ in how they are reached and in nothing else:
`Table.tsx` builds one `callUno` callback and hands the same one to all three. All three
are armed from `canCallUno`, which comes from `legalMoves`, so a third entrance teaches
the client no rule the server did not already send.

`U`, and deliberately not the space bar that was asked for first. Space activates whatever
button holds the focus and the controls row is a wall of them, so bound there it fires Draw
and the call together for anyone who had just clicked Draw - the same missclick the control
order exists to prevent, reached through the keyboard instead. It also scrolls the page.

Two guards are the whole hook:

- **The listener loses to anything a player types into**, which the chat on the same screen
  makes mandatory: without it a message holding the letter calls UNO once per keystroke.
  `isContentEditable` is checked through the attribute as well, because jsdom does not
  implement the property and a test-only guard would pass against a browser that ignores it.
  Modifiers and `isComposing` are skipped too, leaving Ctrl+U to the browser and an IME to
  its word.
- **Every input lives in a ref and the listener attaches once.** In the dependency list they
  would tear the listener down and rebuild it on every render of the table, which is every
  move anybody makes.

The button wears the shortcut in a `kbd`, `aria-hidden` and hidden under `(hover: none)`
since a touchscreen cannot reach it; the button's `aria-label` is what states that the
lone letter is a shortcut at all.

The same hook gives the draw slot a key: the initial of its label, `P` (Piocher) in French
and `D` (Draw) in English, read from the catalogue as `drawKey`. It presses Take N under a
stack and Draw otherwise, never End turn, which shares the slot but is not a draw.

## Card themes

Five faces on offer - poster, classic, flat, letterpress, neon - chosen by **each
player**, in `localStorage` beside the hand-sort mode, the mute flag and the palette. A
sixth, `minuit`, exists but is not offered until it is found; see below. An unrecognised
stored value falls back to the default rather than to a hand of blank cards, and the
check reads `ALL_CARD_THEMES` so a found face survives a reload.

`poster` is the one that ships: the pigment fills the card edge to edge, the numeral
drops into the bottom-left corner at poster scale with its baseline BELOW the viewBox so
the card's own border crops it, and the shape token moves to the top-right where a fanned
hand does not cover it. It is the only face whose `layout` is `'corner'` and the only one
whose `stock` is `'pigment'` rather than a colour - a face with no edge of its own, where
the gap between cards does the separating.

`classic` is no longer the default, deliberately: it is the printed card, its yellow
numeral measures 1.67:1, and a face that fails a contrast floor is not one to ship to
somebody who never opened the preference. It stays on offer for anyone who wants it. It is a display
preference, not a table option: two people at the same table can run different ones
and the game is identical, so nothing about it crosses the wire. No protocol type, no
`room:create` field, no server code, no socket test.

A player picks one from the previews on the home screen - a two-up grid in the
right-hand column, each card labelled with its name and what it is for - or cycles
through them from the button next to the mute toggle in the table's masthead.

Each theme's decisions are data in `lib/card-themes.ts` and `Card.tsx` reads them -
the same reason `palette.ts` exists. Only what needs a different _structure_ is a
branch in the component: whether the oval is drawn, whether the panel is filled or
outlined, whether the numeral carries a glow. A value that merely differs per theme
is a table entry.

Three rules constrain any face somebody adds:

- **The shape tokens stay.** Colour is never the only signal here, and a theme does
  not get to opt out. Where a pigment is too pale for its stock, the token keeps the
  colour and gains an outline - letterpress does this, because a yellow diamond on
  cream measures 1.55:1 and a shape nobody can see is the same as no shape.
- **The accessible label does not change with it.** The label is game state; the face
  is a preference. Asserted for every theme in `Card.test.tsx`.
- **Contrast is measured, not judged.** `card-themes.test.ts` holds every theme but
  classic - the default included, which is the point of changing it - to 4.5:1 for the numeral against the ground directly beneath it, computed
  from the declared colours so no browser is needed. Classic is exempt in writing: it
  is the printed card everybody already has and its yellow measures 1.67:1, which is
  a property of that card and not of the theme mechanism.

The numbers were also verified against rendered pixels in Chromium - hide the glyph,
re-screenshot, and diff, so a glowing theme is measured against its own halo rather
than against the card behind it:

| Theme       | Worst numeral contrast | Where                                 |
| ----------- | ---------------------- | ------------------------------------- |
| poster      | 4.98:1                 | white numeral on red                  |
| classic     | 1.67:1                 | yellow numeral on the bone oval       |
| flat        | 4.98:1                 | white numeral on red                  |
| letterpress | 15.6:1                 | ink numeral on paper stock            |
| neon        | 5.3:1                  | cream numeral against the yellow glow |

The figures are the 5th percentile of fully-covered glyph pixels; the single worst
pixel sits around 2% lower, which is screenshot encode rounding rather than anything
a player can see. Antialiased edge pixels are excluded on purpose - their ratio is a
fact about antialiasing, not about legibility.

That measurement is what turned neon from the least legible of the four into the
second most. It was first drawn as the boldest with an explicit caveat that the glow
cost contrast, and offering an option already known to be the weakest is not a choice
but a trap. Two changes inverted it: the numeral became cream on a near-black ground,
and the glow became a blurred copy _behind_ the glyph at half opacity rather than a
shadow bleeding through it, so the colour the eye receives inside the numeral is the
numeral's own. Flat's light ink is pure white rather than the printed cream for the
same measured reason - on the fixed red pigment cream reaches only 4.42:1, while
white reaches 4.98:1.

`palette.test.ts` fails if any of those declared colours ever drift from
`tokens.css`, so the floor cannot rot behind a passing suite.

The preference reaches every card through a context in
`components/CardThemeProvider.tsx` rather than a read inside `Card`, because the
cycler on the table has to repaint the hand, the discard pile and the draw pile at
once. `Card` also takes an optional `theme` prop, which only the home screen's
previews pass: each preview renders the real `Card` so it cannot drift from the face
it is offering.

### The face that is found rather than chosen

`minuit` - a printed card seen at night, bone on a dark oval - is in
`HIDDEN_CARD_THEMES` and unlocked by typing the Konami sequence at the table
(`hooks/useKonami.ts`). Nothing about it is special at render time: it carries a full
spec like the rest, and the only thing hiding it is its absence from `CARD_THEMES`,
which the pickers, the cycler and the contrast tests all read. `ALL_CARD_THEMES` is
the union and is what the type and the spec record are built from.

Four decisions worth not undoing:

- **The unlock is a display preference**, in `localStorage` under `uno.pref.konami`
  beside the others. It changes what one player sees, crosses no wire, and losing it
  costs nothing but typing the sequence again.
- **Finding it puts it on immediately.** A face that has to be cycled to after being
  found is a preference, not a discovery.
- **`nextCardTheme(theme, unlocked)` takes the unlock**, so a locked player never
  lands on a face they have not found, and a found face joins the _end_ of the ring -
  the familiar order is untouched. A player holding `minuit` who is somehow no longer
  unlocked lands back on the first visible face rather than nowhere.
- **It clears the same measured floor.** Its numeral is bone, not the card's own
  colour: on this stock red reads 3.82:1 and blue 3.25:1, both under the set's floor,
  while bone reads 16.87:1. The colour is carried by the whole panel instead, where it
  cannot be missed. `card-themes.test.ts` asserts the floor, that `CARD_THEMES` does
  not contain it, and that the cycler skips it while locked.

The reveal is one sweep of ink across the table (`.table-screen[data-unlocked]::after`),
cleared by `onAnimationEnd` - deliberately not a glow or particles, because the page is
flat colour separated by rules and owns no vocabulary for either.

## Sound

Everything is synthesised with the Web Audio API in `lib/audio-engine.ts` -
oscillators and envelopes, no audio files at all. No binaries in the repository, no
licences, and each sound is a few numbers to tune.

Two traps encoded there:

- An `AudioContext` is born suspended and stays mute until a user gesture. The
  first cue of a session races that unlock - measurement showed the context is not
  even constructed until then - so `play` resumes and _then_ emits.
- Endings come in pairs, `roundWon`/`roundOver` and `matchWon`/`matchOver`. One
  cue for both congratulates the loser.

Nothing in `audio-engine.ts` is unit-testable, since jsdom has no Web Audio. It is
checked in a real browser by wrapping `AudioContext` and asserting oscillators
actually start.

## Palette

Paper, ink, or the machine's own setting, in `localStorage` beside the card face.
`ColourModeProvider` writes `data-theme` on the document root, which is what `tokens.css`
keys its two explicit palettes on; `system` REMOVES the attribute rather than setting it
to anything, because the media query is the fallback and an attribute present but
matching neither palette is a trap for the next selector written against it. It sets
`color-scheme` alongside, or a page forced to ink still draws light native scrollbars.

`system` is the default and a real option: somebody who told their OS they want dark has
already answered. The other two exist because that setting is often not a preference
about a game - a laptop on a schedule flips at sunset - so the switch is on the home
screen AND in the table's masthead, reachable mid-match.

Sound is on by default, with a mute toggle in the masthead persisted in `localStorage`.
Nothing can play before the click that creates or joins a table, so opening the page
is never a surprise.

## Internationalisation

`i18n/` holds English and French. A browser asking for French gets it; a chip on the
home screen - right-hand column, under the card-values panel - switches instantly and
the choice is remembered. Like the card theme it is a per-player display preference
that crosses no wire.

**Every catalogue entry that varies is a function, not a template with holes in it.**
That is the whole design.

English builds "Ana wins" from a name and an `s`; French builds "Ana gagne" from a
different stem, and "You win" becomes "Tu gagnes" where the verb changes rather
than the pronoun. English pluralises at zero, French does not - "0 cards" but
"0 carte". A catalogue of fragments joined by the caller can only ever express the
grammar of whichever language was written first, usually English and invisibly.

So the unit of translation is a whole sentence and each language owns how it is
built. Events a player performs all take `isYou`, because French needs it where
English does not: "Toi a posé" is wrong and has to become "Tu as posé". English
ignores the argument, which is stated once rather than argued with per parameter.

Adding a language means adding a file that satisfies `Messages`. The tests assert
that every catalogue covers exactly the same keys and leaves nothing empty, which
is the part that rots.

**A pure module cannot read a context, so it takes `Messages` as a parameter.**
`gameReducer(state, action, messages)`, `describeEvent(event, nameOf, mySeat, messages)`,
`cardLabel(card, disabled, messages)`. Importing a catalogue into `lib/` - or into an
exported function in `components/` - would pin the language at build time and no
control could change it. `useGameSocket` closes the current catalogue over the reducer
it hands `useReducer`.

### How to know the sweep is finished

Three sweeps have now declared this complete. The first two were wrong, and both were
wrong the same way: they grepped for the handful of strings they had just fixed, found
none, and reported zero English left. That proves a fix was applied and nothing else.

So the question is settled by tests rather than by looking, and there are two of them
because neither is sufficient alone:

- **`i18n/no-english.test.ts`** parses every module in `components/`, `screens/` and
  `App.tsx` with the TypeScript compiler and makes every string literal justify
  itself. Two rules: nothing a person reads or a screen reader speaks - JSX text, and
  `aria-label`, `title`, `placeholder`, `alt` - may contain a word; and no literal
  anywhere in those files may read as English, meaning a phrase, a trailing ellipsis,
  or a lone SHOUTED or Capitalised word. The syntax is what decides: `aria-label`
  reaches a human, `className` does not, and `'btn btn-primary'` is two English words
  to any heuristic that does not know which attribute it sits in. Lower-case single
  words are deliberately allowed, because `'circle'`, `'stroke'` and `'wild4'` are
  what these modules are made of. `UNO` is the one allowed word: it is the brand.
- **`e2e/i18n.spec.ts`** plays a game in a `fr-FR` browser and searches the rendered
  page - visible text _and_ every accessible name - for a list of English-only words.
  A string can be absent from every component and still arrive in English from a table
  two modules away, which is exactly what happened.

Three habits of a missed string, all found this way:

- **A lookup table in `lib/`.** `palette.ts` held `COLOR_NAME`, an English
  `Record<Color, string>` that `Card`, `CentreStack` and `ColourPicker` all read - so
  a French player's discard pile said "Green in play" and every card in their hand
  announced itself as "Red 7". It is gone; naming is `messages.colour()` and
  `messages.card()`, and `palette.ts` keeps only values. `sort-hand.ts` had made the
  same mistake with its labels earlier.
- **A `Record` rendered through a variable.** `Seat.tsx` kept `'reconnecting…'` and
  `'left the game'` in a `Record<SeatStatus, string>`. No JSX, no attribute, nothing
  for a reviewer's eye to catch - which is why the guard checks every literal in the
  file and not only the ones in markup.
- **An accessible name.** The largest class by far, and invisible to anyone reading
  the screen: card labels, `Choose the new colour`, `Match format`, `Dismiss: …`,
  `Face-down card`. A sighted review of a French page shows none of them.

Two constraints worth knowing before touching this:

- **A card's accessible label is game state, and must not move with the card theme.**
  It now depends on the language, which is the other axis; `Card.test.tsx` asserts it
  is identical across every face in both languages.
- **Never assert on an English string to establish a non-language fact.** The leak
  test in `e2e/game.spec.ts` counted face-up cards as "those whose label is not
  `Face-down card`". Translating that label would have made every card look face-up
  and the security assertion pass vacuously. `CardBack` now carries `data-face-down`
  and the test counts that.

## Accessibility, briefly

Colour is never the only signal - cards carry shape tokens in every theme, and the
log says in words what the animations dramatise. Tap targets are
44px, the card-theme controls included. The countdown is a live
region that only becomes assertive in its last seconds, because a polite update
every second would queue up behind itself in a screen reader. `prefers-reduced-motion`
removes the pulse but not the number, because the number carries information.

## Things that have gone wrong here before

- **A stale `dist/`** meant a new client against an old server; the view arrived
  without a field and the whole table went blank. There is now an error boundary
  outside `App`, so a bad render explains itself and offers a reload that rejoins.
- **Duplicated lookup tables.** Colour swatches were defined in four files. They now
  live in `lib/palette.ts`. When you need a table in two places, that is the pattern -
  but only for values. The colour _names_ moved there too and that was a mistake: a
  word belongs in the catalogues, and one sitting in a language-free module can only
  ever be English. Deduplication and translation want opposite things, and translation
  wins.
- **Layout judged by eye.** Several defects were only visible by measuring computed
  styles or DOM geometry in a real browser - and one "bug" turned out to be a
  screenshot taken mid-transition. Sample after animations settle, or deliberately
  mid-flight at a timestamp computed from the keyframes.
- **An animation with no resting state.** `.pile-draw::after` is the ghost card that
  peels off the draw pile. It set `background: var(--bone)` and an animation running
  0.55 → 0 opacity, but no `opacity` of its own and no `animation-fill-mode` - so
  when the 420ms animation ended the element snapped back to the initial value, 1,
  and covered the pile with an opaque cream rectangle for the rest of the game (the
  class is never removed; `drawNonce > 0` forever). It was reported as the pile
  "rendering blank and pale". **Any decorative overlay states its own resting value
  in the base rule**, the way `.fx-flash` does; a keyframe's 100% is not a resting
  state unless the fill mode says so. Measured after the animation settles in
  `e2e/game.spec.ts`.
- **A conditional control in front of a permanent one.** The UNO button was rendered
  before the control that ends the turn, and `callUno` becomes legal in the middle of a
  turn - so it appeared under the cursor and slid Draw out from under it, costing a card
  nobody asked for, under a clock. **Nothing conditional may precede something
  permanent**, and the first control carries a width floor because it swaps its own label
  three ways (Draw card / End turn / Take 4) and must not move while the words change.
  `Table.test.tsx` asserts the order.
- **Controls at the bottom of a growing column.** The language and card-theme
  preferences ended 372px below a 900px fold once the home screen's left column had
  grown to seven blocks, while the right column held one panel and a screen-high
  void. Nobody found them. `e2e/layout.spec.ts` now measures both viewports; the
  cheapest fix for "it does not fit" is usually the empty half of the page, not
  making something smaller. The lobby inherited the same problem when the
  configuration moved into it, and got the same answer: two columns past 900px, and on a
  phone the points table takes a scroll container while the seats and **Start** stay
  inside the fold. Measured at 390 × 844 in the same file - the seats are what a lobby is
  for, so they are never what gets capped. Whose turn it is repeats on a plate in the
  masthead for the same reason: the headline says it far louder, but the columns stack
  below 1040px and put it a scroll away, and the opponents rail says nothing at all when
  the seat on turn is the reader, who is not in it.
- **Three phone-only breaks, found by playing a full game on six emulated phones.** At
  320px the sort row kept its full width beside the action bar and squeezed the bar to
  about 20px, so a tap on UNO landed on "As dealt"; below 30rem the sort row now takes
  its own line. The end-of-game veil was `position: absolute` over a table several
  screens tall, so its buttons sat mid-page and off screen; it is `fixed` to the
  viewport. The chat field was 12px, and iOS Safari zooms the page on focus into any
  field under 16px; it now has a 1rem floor, and **no text input may go below 1rem**. `e2e/layout.spec.ts` covers
  the first and third at 320px; the end screen needs a full game and is not covered.
- **Installed to the home screen, the table runs without browser bars.**
  `apps/web/public/manifest.webmanifest` (`display: standalone`) and the Apple meta tags
  in `apps/web/index.html` make it installable. The iOS status bar style is `default`, not
  `black-translucent`: the layout has no `safe-area-inset` padding, so a translucent bar
  would draw over the masthead. Switching it needs those insets first. iOS ignores the
  SVG and 32px favicons and uses the full-bleed 180px `apple-touch-icon.png`.
