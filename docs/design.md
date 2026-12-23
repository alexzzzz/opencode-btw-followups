# Design notes

Reference behind every decision in this plugin. Read it before you change the dialog, the
prompt, the install notes or the build, because each item below cost a measurement to find.
The sources carry no comments: a name says what a thing does, and this file says why it is
shaped that way. `README.md` carries what a user sees.

The exported names follow the domain — `SessionThread`, `AnswerPlayback`, `AnswerPointer` and
`PanelGeometry` — rather than the file names, which stayed short as the modules grew. Renaming
the files would move every import without adding a fact, so the names live in the code and here.

## What the host does not expose

Checked against the published types of `@opencode/plugin` and `@opentui/core` that `package.json`
pins, and against the loader in the host's own plugin source. Do not design around these as if
they might appear. The versions in use move without this file: `bun pm ls` prints them, and the
evidence below was gathered on `@opencode/plugin` 2.0.22 and `@opentui/core` 0.5.17.

- `session.generate` writes nothing back into the session. There is no server-side thread
  to read or write, so the thread travels inside the prompt, and a side question never moves
  the session's message count by itself.
- A tool called during `session.generate` is never executed, and the reply comes back empty.
  The host offers the agent's tools but has nowhere to put a result, and it writes nothing
  back, so an executed tool would leave no trace in the session either.
- The answer arrives as one string, and the session event stream carries nothing while the
  call runs. True streaming is not available, so the newest answer is revealed on a timer.
- The host keeps its syntax style private, so a fenced block has no colour unless the plugin
  registers one.
- The `spinner` element exists in the host but is not in the element catalogue a plugin may
  use.
- The dialog host gives a panel no height limit, so the height cap lives here. It is read as
  the window draws rather than captured when the window opens, because a terminal that
  shrinks under an open window has to take the panel down with it. The message count a turn
  is compared against is read as the window draws it too, since the line under the newest
  answer is about the session as it stands.
- `text.base` and `markdown.text` both resolve to `$hue.neutral.200`, so colour cannot tell
  a question from an answer.
- `InputRenderable.submit` invokes its listener with `{}`, so a field that owns its value
  reads the field rather than the event.
- The dialog lives in the host's own stack, not in this plugin. Cleanup has to close it, or
  a hot reload leaves it drawing from state that no longer exists.
- A new `plugins` array entry takes effect only when the server builds its plugin list at
  startup. `opencode reload` does not rebuild that list.
- Directory junctions and symbolic links under `<config>/plugins/` are not discovered. That
  directory has to hold real files.
- A plugin carries no version of its own. The loader reads a version from the package it
  installed, and a plugin loaded from a directory has none. The plugin contract is an id
  and a setup function, and there is nowhere in it to put a version.

## Tools

A side question must not run a tool, and saying so in the prompt does not always hold. A
model that means to do something announces it, then reaches for the tool, and the reply
ends empty.

The measurement was taken on the free tier at provider `opencode`, with the same session,
the same model and the same prompt, in one process and with no restart. Fourteen tools left
in place answered every request. An emptied tool set came back as a 503, and so did a
removed one, and so did a single tool put in their place. The gate reads a request that
carries no real tools as one that did not come from OpenCode, and turns it away.

So the tools stay, and the rule in `RULES` is all that holds them. A model that ignores the
rule costs the reader one empty answer, which the dialog reports with the question attached.
Measure again on the tier the reader is on before anything here changes the tool set.

Several answers in a row are not built. They would need the model to signal that it wants
another turn, and a tool call is the only such signal the host supports here. A text marker
would work and was not wanted.

## Clearing the thread

`Delete` drops the thread, and it is also the key a focused textarea takes as a forward
delete. A `mode: "modal"` keymap layer resolves ahead of the focused renderable, which is
what lets the window take the key at all. The window takes only an unmodified `Delete`, and
only while no answer is active, the composer is empty and the quick prompt list is closed. A
composer holding text keeps it, the command returns `false`, and the field deletes as it
always would. The host's input keymap binds `Ctrl+D` and `Shift+Delete` to the same forward
delete, and the terminal window does not take either. `Ctrl+Delete`, `Shift+Delete`,
`Alt+Delete` and `Meta+Delete` all belong to the field and never arm or confirm a clear.
`unmodifiedDeleteKey` in `src/interaction.ts`, re-exported through `src/dialog.ts`, checks
the key and all four modifiers; the desktop composer applies it before the empty-field, list,
active-answer and turn-count checks, and a modified press returns to the field's default
behavior. A modified press is a field or host shortcut, so taking it as a clear would drop the
thread instead of editing the text. `test/dialog.test.ts` holds plain `Delete` accepted, each
modifier rejecting it and other keys rejecting it.

One press would therefore sit one careless keystroke away from throwing away a conversation
that cannot be recovered, so the drop waits for a second press within four seconds and the
footer carries the warning while it waits. `src/confirm.ts` is a pure state machine behind the
warning, with the clock and one-shot timers injected, and `test/confirm.test.ts` holds its
transitions, including every module-level disarm path.

Autorepeat must not confirm the warning it just armed. A press the host marks as a repeat with
`eventType: "repeat"` or `repeated` is ignored. Under the kitty protocol a release event can
also arrive after the arming press, and when one has been observed the armed press was let go,
so the next press may confirm; a key still held down has repeated without releasing and cannot
take that path. A terminal that reports no release events still needs a deliberate action: the
second press must come within 300 ms of the arming press and then a 400 ms guard must pass with
no further press. A third press inside the guard cancels the warning, so a steady auto-repeat
cannot complete the pattern at any rate: a repeat interval longer than 300 ms makes each press
re-arm rather than enter the guard, and one of 300 ms or less enters the guard only for the
next repeat to cancel it, because the guard is longer than the quick window. A later isolated
press re-arms the warning rather than confirming. Typing the first character into the composer
disarms the warning, because an empty composer is the only place the key means a clear. Asking
a quick prompt, submitting a question, retrying a failed one, and closing the window disarm it
too, because each starts new work or ends the view under the warning.

The warning takes the footer row: on the shortest terminal `transcript()` allows the panel
is already full once the composer has grown to `COMPOSER_ROWS`, and one more row would push
cells past the panel edge. The footer is the row that is always on screen, so it takes the
warning whole for those four seconds.

What a clear leaves alone is deliberate. The turns and the failure go, because the failure
names a question that is not in the thread. A request already sent is not called off and its
answer joins the emptied thread, the queue keeps what has not gone out, and the draft stays:
the reader asked to drop the history, not the work in progress. A paused queue stays paused,
so clearing a failed thread cannot turn into an automatic retry. A new question resumes it.
A clear also resets the reveal timer and the "new answers below" notice, since both count turns
that are gone. A confirmed clear stops active answer playback before the turns go, so no reveal
tick keeps writing against the cleared thread; the played-answer memory and the next answer's
playback stay as they are.

## The questions asked before

`Up` at the very start of the composer brings back the last side question, and `Down` at its very
end walks forward again. The list follows the host's prompt in the terminal
(`packages/opencode/src/cli/cmd/run/prompt.shared.ts`, `movePromptHistory`) and in the web app
(`packages/session-ui/src/v2/components/prompt-input/interaction.ts`, `canNavigateHistory`); the
keys around it follow the field itself.

What the host settles, and this window keeps:

- The list runs oldest first and `Up` enters at the newest question. A second `Up` moves one
  back, and `Down` moves one forward.
- The list is capped at 100 questions and drops a question that repeats the one before it.
- The cursor lands at the start of an older question and at the end of a newer one, which is
  where the reader would type next in either direction.
- `Down` past the newest question brings back the draft the walk started from, at its end.

Where this window goes further than the host: every press first does what the field would do.
`Up` moves the cursor one visual line up, wraps included, and only a press with nowhere to go
walks the list. That press either sits at the very start of the text and recalls, or sits
anywhere else on the first line and goes to the start of the text. `Down` is the mirror: one
visual line down, then the next question at the very end of the text, or the end of the text
from anywhere else on the last line. The host's own prompt history asks for an empty prompt and
an offset of zero, which leaves a draft of several lines with a dead key on its first line, and
the field's own `move-up` has nothing to do at the top row either.

The walk uses `moveCursorUp` and `moveCursorDown` on the textarea and reads `cursorOffset`
before and after, because the editor is the only thing that knows where a wrapped line ends.
`visualRow` cannot answer that: OpenTUI documents it as viewport relative, so row zero is the
first visible row rather than the first row of the text.

The desktop composer follows the same rule through a rendered-row seam. The field adapter in
`src/gui/field.ts` mirrors the textarea's font and content width into a hidden block and reads
the caret's rendered row, so `src/desktop-controller.ts` can ask whether an offset is on the
first or last visual row. An arrow on an interior row is left to the textarea's own movement and
moves one visual row at a time, wraps included. Only on the true visual first row does an
`ArrowUp` at a non-start offset go to the start of the text, and only on the true visual last
row does an `ArrowDown` at a non-end offset go to its end; the very start and very end still
recall history and restore the draft. Hard newlines stay row breaks in the mirror. The terminal
and desktop keep the same history, selection-guard and IME-composition behavior.

The list belongs to the session's side thread and sits in `SideState.asked` beside the turns,
because it is a fact about what that session asked. A question is stored trimmed, because the
composer already trims it before asking. A clear keeps the list: `Delete` drops the turns the
thread would resend, and what the reader typed is not one of them. The walk itself lives in the
window as an index, the saved draft and `recalledText`, the text of the question actually
recalled, because a position means nothing once the window is down, and the draft is what the
window writes back to `SideState.draft`. What the window writes back is the field it can see, not the saved draft,
whenever the two disagree: an edited recalled question is work the reader typed, and only a
recalled question left exactly as it was recalled is still not a draft. The comparison is
against the recalled text saved when the walk entered that question, not against the item
sitting at the current index: a full history trimmed by a new question or a quick prompt shifts
every index, and an untouched recalled question would otherwise look edited and overwrite the
draft. A field cleared after a recall is written back empty, because the reader who erased the
question meant the erasure.

The same trim moves where the next press walks. The list keeps the newest 100 questions and drops
the oldest on every new question or quick prompt, so a stored index points at a different
question once the history is full. Before computing the next step, `recalled` in `src/history.ts`
finds `recalledText` in the current list and rebases the index to that occurrence. With duplicate
question text it picks the occurrence nearest the stored index, so the walk continues from the
copy the reader was on. If the recalled text is no longer in the list, the press yields no step
instead of guessing. `Up` from a recalled question therefore lands on the question before it in
the trimmed list, `Down` lands on the next real question or restores the saved draft past the
newest, and a shift of several entries lands on the right neighbour too. The draft rules stay as
above: an untouched recalled question restores the saved draft, an edited one becomes the draft,
and a cleared field stays empty. `test/history.test.ts` pins the 100-question cap with literal
questions, one and several trims, duplicate text and a missing recalled entry.

`Down` is cursor movement and nothing else. A press at the end of the last line with nothing left to
recall leaves the cursor where it is, and the quick prompt list is opened by `Ctrl+Up` inside the
window and by the marker in the header, and closed by `Ctrl+Down`. The list is not a place this key
goes: the reader who walks a composer to its bottom is looking for the end of what they typed, and a
menu that opens under that walk is a menu nobody asked for. A draft in the field is still left
alone by the list whenever it does open, because a quick prompt is asked without touching what was
typed.

Both keys sit in the modal layer beside the scroll keys and are held off while the quick list is
open, because the arrows move the list there. Unlike the recall of a scroll key, a press of `Up`
or `Down` is always taken: a command may return `false` to let the key through, which
`KeymapCommand.run` in `@opencode/plugin` documents, but the key would then leave the dialog and
reach the session behind it, and the field's own move is what the window just made.

`cursorOffset` on the OpenTUI textarea is an index into `plainText` in the same units as
`String.length`, which is what the ends of a question are measured against.

## The keys the composer keeps

The composer is the host's own field, not a copy of it. It is a `TextareaRenderable` focused
inside the dialog, and the host registers its whole input table for any focused textarea through
`registerManagedTextareaLayer` (`packages/tui/src/keymap.tsx`, which gathers the `input` commands
for the renderer). Word moves, selection, `ctrl+k`, `ctrl+u`, `ctrl+w`, undo and redo therefore
already behave as they do in the prompt, and the window has never had to bind them.

There is no prompt component a plugin can reuse. The prompt is
`packages/tui/src/component/prompt/index.tsx`, a route component wired to the session, its
autocomplete, its agent and its model, and `@opencode/plugin/tui` exposes a context of
`ui.dialog`, `ui.slot`, `keymap`, `theme`, `data`, `client` and `renderer`, not that component.
The host's text dialog, `packages/tui/src/ui/dialog-prompt.tsx`, is reachable as
`ui.dialog.prompt(...)` and is a separate one-shot dialog rather than a composer inside another
one. What it does show is the convention for a textarea in a dialog: a plain textarea, one
submit command in a `priority: 1` layer, and no other key taken from the field.

The window takes `PageUp`, `PageDown`, `Up`, `Down`, `Enter` and `Escape` from the field, and
each one matches what the host does. `PageUp` and `PageDown` scroll the messages even while the
prompt has focus (`sessionGlobalBindingCommands` in `packages/tui/src/routes/session/index.tsx`,
which is not gated on focus), `Enter` submits, `Escape` closes the dialog, and `Up` and `Down`
walk the history on the rules above. `Delete` the window takes only while the composer is empty,
where the clear it carries is the only thing the key can do; with text in it the command
returns `false`, the key stays a forward delete in the field, and the first keystroke disarms a
warning that was waiting.

`Home` and `End` were the exception. The host binds them to the ends of the input
(`input_buffer_home` and `input_buffer_end`) and jumps the message list on them only while
nothing has focus (`sessionGlobalUnfocusedBindingCommands`, same route file), so a field that
answers `Home` with a scrolled transcript is unlike every other field in the host. The window now
leaves both to the composer and jumps the transcript on `Ctrl+Home` and `Ctrl+End`, two keys the
input table leaves free, and the footer hint names them.

## The badge in the prompt row

The badge is the `btw` the plugin draws in the host's prompt row. It is the reader's way back
to work that is active, waiting in a queue, or paused by a failure while the window is down.
The session id comes from the row, so a badge always opens the thread that owns the work.

The evidence was taken against OpenCode 2.1.2 and its `@opencode/plugin` 2.1.2, whose slot
map publishes `prompt.footer.status` with the session id, the mode and the details flag,
and against `@opentui/core` 0.5.14 and 0.6.6.

- The slot is drawn in the prompt's footer row, beside the label of the working directory
  (`packages/tui/src/component/prompt/index.tsx`). The host makes that label clickable
  with `onMouseOver`, `onMouseOut` and `onMouseUp` on the text, and lightens it while the
  pointer is on it, so the badge follows the same convention: a mouse up opens, and the
  text brightens on hover.
- OpenTUI has no `onMouseClick`. The handlers are `onMouse`, `onMouseDown`, `onMouseUp`,
  `onMouseMove`, `onMouseOver`, `onMouseOut`, `onMouseDrag`, `onMouseDragEnd`,
  `onMouseDrop` and `onMouseScroll`, and an event bubbles up the tree of renderables until
  it is stopped. The handlers therefore sit on the box that holds the two texts, and a
  click on either of them reaches it.
- A click that ends a text selection is not a click on the badge. The host makes that
  guard for its own labels, and so does this one.
- The host's dialog covers the screen with a backdrop that takes the mouse up
  (`packages/tui/src/ui/dialog.tsx`), so the badge cannot be clicked while any dialog is
  up. That is the case the badge is drawn for anyway: the window for that session is
  down, or it is up for another session.
- The host can have the mouse turned off, with `mouse: false` in its config. The badge is
  then drawn and cannot be clicked, and the reader has the command.

## The window on a shorter terminal

The layout arithmetic in `src/layout.ts` owns the pure fit predicate
`windowFits(terminalRows, composerRows)`. It keeps the 15-row opening threshold, so 12, 13 and 14
rows report no room for an open window, including with a six-row composer, and it gives a closed
window its own room rule instead of borrowing the quick list's `listTranscriptRoom`: the panel's
chrome, the current composer and at least one transcript row have to fit inside the terminal.
Fifteen rows fit with a one-row composer, and the six-row composer at that minimum still leaves
one transcript row because the composer caps at six rows; the predicate still carries the
composer term, and a test pins a taller composer leaving no room. `test/layout.test.ts` holds the
below-minimum, boundary and composer cases beside the panel-height tests.

`showWindow` and the dialog use the same `windowFits` rule: opening checks it with the empty
one-row composer, and an open window checks it whenever the terminal rows or its composer height
change. When it reports no room, the dialog closes through the same `props.close` path as the
close button and `Ctrl+Down`, so the existing cleanup writes the draft and reading place and the
thread, failure, pending queue and in-flight request stay in their session. The opening threshold
itself stays unchanged, and a window closed by a short terminal reopens from the badge,
`Ctrl+Up`, `/btw` or an answer raise once the terminal fits again.

## The quick prompts

The quick prompts are the prepared questions the window offers, so that a reader who wants to
know how it is going does not have to write the question down first. The last of them asks what
is new since the previous answer, which is the question a reader of a thread comes back with.
They sit behind one marker in the header of the window: the marker opens the list of all of
them, centred in the panel, floating over the transcript.

The rows the transcript may take are decided in `src/layout.ts`: it takes the terminal rows,
whether the list is open, the composer's current rows and the rows the card needs, and returns
ready maximum and minimum heights. `listTranscriptRoom` also exposes the rows available to the
list itself, so the card does not measure its dress from the whole panel. The arithmetic behind
these decisions stays inside the module, so the window and the command that opens it ask a
decision rather than carry the constants. `test/layout.test.ts` holds the rules.

`quickCardGeometry` in `src/quick.ts` measures the card from the prompt text, the panel width,
the number column, the gap, the padding and word wrapping. It returns the rows each prompt takes
and the viewport that fits the transcript room. `test/quick.test.ts` holds the geometry and the
scroll position that keeps the chosen prompt visible.

The evidence was taken against OpenCode 2.1.2 and `@opentui/core` 0.5.14.

- The panel is the host's `large` dialog, which is 88 cells wide
  (`packages/tui/src/ui/dialog.tsx`, `dialogWidth`). The prompts are 15 to 35 cells long,
  so each of them takes a row of the list and none of them is cut.
- The marker sits between two spacers in the header row, so it lands in the middle of the
  row: it is where the reader already looks, and a row of its own would cost the panel a
  row.
- The list is an absolute child of the panel: a row below the header, and a `zIndex` above the
  transcript. An absolute child is taken out of the parent's flow, so nothing inside the window
  moves when the list opens. The transcript keeps its size, its scroll position and the reader's
  place in it.
- The list is a block rather than a band across the panel, because a band cuts the answer behind
  it into two pieces that read as one. The block is the longest prompt plus the number column,
  the gap and the padding, which is 42 cells for the prompts of today. A narrower panel gives it
  the panel width less a cell on each side. The prompts then wrap, and the card height counts
  every wrapped row. A 30-cell panel gives a 28-cell card with nine prompt rows. A 20-cell panel
  gives an 18-cell card with seventeen prompt rows.
- The block draws no frame. The host draws the panel's frame, and a box inside it reads as a box
  inside a box; the raised background and a blank row are what lift the list off the transcript.
- The block starts under the header, and the window grows to meet it. While the list is open the
  transcript may take the rows the terminal has left once the chrome and the composer are paid
  for. A seventeen-row terminal with a one-row composer gives the list eight rows. The same
  terminal with a six-row composer gives it three rows.
- The card uses its padded dress only when the whole padded height fits the transcript room.
  Otherwise it drops to the prompt rows alone. If those rows still do not fit, the card becomes a
  scroll viewport capped at the available rows. Moving the pick with either arrow or the pointer
  scrolls the chosen prompt into view. A prompt taller than the viewport keeps its first row
  visible. The list therefore stays above the composer and footer on a short terminal. The
  desktop quick list follows the same picked-row rule through `quickRowScroll` in
  `src/quick.ts` behind the `src/gui/quick-scroll.ts` adapter that `src/gui/dialog.tsx` drives on
  each pick: when the list overflows in a short window, a changed pick moves the list's
  `scrollTop` by the minimum needed to show the row's full height, or its top when the row is
  taller than the viewport; a row already in view and a tall window leave the scroll position
  alone, and mouse hover and click behavior stay unchanged.
- The list takes the keyboard as well as the mouse: Down moves the pick and wraps from the last
  prompt to the first, Up moves it back and wraps from the first to the last, Enter asks the picked
  prompt, and Esc closes the list and leaves the window standing. Both arrows wrap, because an
  arrow that turns into a way out drops the list under a reader who is walking it, and Esc is the
  way out every list in the host answers. Every close path — Esc, choosing a prompt by click or
  Enter, the header marker closing the list, and `Ctrl+Up` or `Ctrl+Down` — runs through the one
  `closeList` routine in `src/dialog-controller.ts`, which drops the list and returns focus to
  the composer unless the whole window is being disposed. Opening the list through the one
  `openList` routine returns focus to the composer the same way unless disposing, so the header
  marker, `Ctrl+Up` and the open effect all leave the caret in the field: the marker click's
  first typed character lands in the composer and closes the list instead of being eaten by the
  button. Any content change in the composer closes the list through the same routine, including
  deleting the last character so the field becomes empty: the
  first edit says the reader is writing their own question, and an empty field after a backspace
  is an edit as much as a filled one. Asking a prompt through the list still leaves the composer's
  text untouched, disarms an armed clear warning and scrolls the transcript to the end, and
  returns focus to the composer. The pick is the row in the base colour with an accent number, the
  rest stay muted and faint, and a hover puts the pick under the pointer, so the row a click would
  ask is the row Enter would ask. The bindings sit in the modal layer beside the scroll keys and
  are enabled only while the list is open, so Enter still asks a typed question and the arrows
  still move the cursor when the list is down. Delete is held off while the list is open, so a
  menu never drops the thread behind it.
- A key event that belongs to an active IME composition is not a list command. The shared
  `quickListDecision` in `src/quick.ts` returns no decision while `event.isComposing` is true,
  so the Enter that commits the composition, the Escape that cancels it and the arrows that
  walk its candidates reach the composer and IME instead of asking a quick prompt, closing the
  list or moving the pick. The desktop window's capture listener returns at once for a
  composing event, before the decision runs or anything is prevented or stopped, so no key
  path takes a composing press; the composer's own key handler and the root handler for
  `Ctrl+Up` and `Ctrl+Down` also return at once for a composing event, so a committing Enter is
  never treated as a submit and a composing chord never toggles the list or closes the window.
  Without an active composition
  plain Enter, Escape and the arrows keep their decisions above, and modified Enter still
  passes through. `test/quick.test.ts` holds composing Enter, Escape, ArrowUp and ArrowDown
  yielding no decision while the same keys without composition keep theirs.
- Typing closes the list, and `Enter` with the list up asks the pick even over a filled composer,
  leaving that text in the field. A reader who starts typing has decided that none of the prepared
  questions says what they want, so the list is something to read past while they type; a list
  that is open beside text was opened on purpose, because the keystroke that filled the field put
  it down and only `Ctrl+Up` or the marker brings it back. That open list is the decision to pick,
  and the question being written is not thrown away by it: it goes out after, from the list down,
  and `Esc` puts the list down and leaves the text for the field's own submit. The measurement was
  a live window on OpenCode 2.2.5 with the six prompts of today: `Ctrl+Up` with `654654rgregrg232434`
  in the field opened the list over it, `Enter` asked the picked prompt and left the same text in
  the composer, and `Esc` then `Enter` asked the typed question.
- The background is what says the two are separate, because the transcript is drawn under it.
- The click is a mouse up, because that is the click OpenTUI sends. A click that ends a text
  selection is not a click on a prompt, and the host makes that guard for its own labels.

### The list from the session prompt

`Ctrl+Up` in the session opens the window with nothing asked, and `Ctrl+Up` inside the window
opens the list of prepared prompts.

The evidence was taken against OpenCode 2.2.0, the published types of `@opencode/plugin/tui`,
and a live press on the prompt and in the window.

- The host publishes no text of its prompt. `PromptFooterInput` carries the session id, the mode
  and the details flag, and the slot map publishes `session.composer.top` with the session id
  alone, so a shortcut cannot test the field for emptiness. It is a modifier combination instead.
- Neither `Ctrl+Up` nor `Ctrl+Down` appears in the default keybind table of the installed host,
  and `Ctrl+Up` reached the plugin on a live press while the arrows kept moving the cursor. The
  way out therefore mirrors the way in: the list goes down on `Ctrl+Down` first, and the window
  once the list is down.
- A slot above the composer renders in the flow and has no overlay to move into: the list took
  its rows and the prompt moved down under it, which is not what a reader wants. The slot map
  offers no overlay either, since it lists `app`, `home.footer`, `prompt.footer`,
  `session.composer.top`, `session.panel` and `sidebar.*`, and `PanelPresentation` is `"panel"`
  or `"fullscreen"`.
- A dialog is the one layer the host draws above the session, so the list lives in the window,
  which is a dialog. The prompts are the window's own, so a pick is asked as a side question and
  the conversation is left alone.
- The session command is disabled while a window is up, because a global layer can otherwise take
  the key before the dialog's own layer sees it: the registry reads priority and registration
  order when two active layers bind the same key. The guard is safe under either reading, since
  the key does nothing in the session while the window covers it, and it leaves `Ctrl+Up` inside
  the window to the window.

## The markdown of an answer

The answer is drawn by the host's own markdown renderer, which takes the content and the
syntax style and builds one block per top-level piece of the answer. The order of those
two props is load-bearing, and the host writes its own markdown the same way: the style
first, the content after it.

The renderer builds its blocks when the content lands. A block built without a style keeps
none: the highlighter is handed an undefined style, throws, and the renderer falls back to
the raw source, so `**`, `#` and backticks land on screen.

The measurement was taken against `@opentui/core` 0.5.17, the version OpenCode 2.0.32
carries, with the host's own test renderer and an answer that carries a heading, a bold
paragraph and a numbered list. The plugin's order, `content` before `syntaxStyle`, printed
the list items as raw markdown and logged `Code highlighting failed, falling back to plain
text: TypeError: undefined is not an object (evaluating 'syntaxStyle.getStyle')`. The host's
order printed the same answer with the list marker, the bold and the inline code styled.

The list is the piece that breaks and the paragraphs are not. When the style lands after
the blocks are built, the renderer hands the style to the blocks it already has, and the
paragraphs and the heading take it. The list is a box of its own, and its rows are only
rebuilt when their text changes, so the rows keep the style they were built without.

A reopened window shows it and an answer that arrives in front of the reader does not. The
reveal writes the content again and again, and a later write rebuilds the list, which picks
the style up on the way. A reopened window writes the content once, so the list keeps what
it was built with. An answer short enough to arrive in one write breaks the same way on
the first display.

The colour is read from the same place as the style, so it goes before the content too.

The renderable's `streaming` prop decides whether a trailing line that may still change waits for
its end. Measured against `@opentui/core` 0.9.9 with the test renderer: while streaming, a trimmed
answer ending in an HTML block drew only the paragraph before it, a trimmed setext heading stayed
a paragraph, and an unclosed `**` had its markers concealed. With streaming off the same answer
draws the HTML block, parses the setext heading as a heading, and shows the unclosed markers
literally. `Turn` takes an explicit streaming state, and `src/window.tsx` streams only the newest
answer while its reveal is active, so completed and older answers draw final Markdown.
`test/fixtures/markdown-final.ts` holds those cases, and `test/fixtures/markdown-pointer.ts` runs
the pointer rail and copy checks on a trimmed answer with a setext heading and a trailing HTML
block. The renderer's setext heading text carries its underline in 0.9.9, so `src/pointer.ts`
strips that trailing underline when it copies a heading.

## The paragraph a click copies

The resolution below — the plain-text conversion, the block lookup, the point-in-box check, the
selection guard and the rail string — lives in `src/pointer.ts`. The dialog passes the renderable
surface and a selection-guard adapter, and consumes the place, rail and copy text from the one
result; the OpenTUI field names stay inside the module. `test/pointer.test.ts` holds the rules.

A click on one piece of an answer puts that piece in the terminal clipboard, so a command or a
sentence the reader wants out of the window does not have to be dragged across by hand. The
piece is what the renderer already builds one of per top-level block, so a click on a paragraph,
a list, a table or a fence copies that piece alone.

The evidence was taken against `@opentui/core` 0.6.6 with the test renderer, the markdown
renderable in `internalBlockMode: "top-level"`, and its mock mouse.

- `renderNode` is the hook: the renderer asks it once per top-level block, hands it the token and
  a `defaultRender`, and a handler set on the renderable it returns catches the click. Inline
  tokens never reach it, so a click on a bold word inside a paragraph is a click on the
  paragraph.
- Returning the renderable `defaultRender` built keeps `canUpdateInPlace` true, which the reveal
  needs: a wrapper of the plugin's own would be rebuilt on every write, and the reveal writes
  once per step for a second and a half. A block that arrives keeps its margins too: one answer
  carrying a heading, a paragraph, a fence, a list and a table measured the same row and height
  for every block with the hook and without it.
- The handler reads the text at the click from the block the renderable belongs to. A renderable
  updated in place keeps the closure it was built with: a paragraph that grew from `First
  paragraph.` to `First paragraph, now longer.` still copied the short one until the text was
  read from the state at the click instead. That state is `_blockStates` on the markdown
  renderable, which the published types carry.
- The copy is the plain text of the piece: the markers come off a paragraph, a link gives its
  label, a fence gives its code without the fence, a list keeps its numbers and its nesting, and
  a table gives rows of cells. A reader who clicks a shell command gets the command, not the
  backticks around it. `src/pointer.ts` holds that, and `test/pointer.test.ts` holds it in place.
- Modern markdown block data carries an item's optional checked state, and `answerToken` carries
  it onto the item token. A task item renders `[x] ` or `[ ] ` after its bullet or number, with
  nested items keeping their indentation, so `- [x] done` copies as `- [x] done` and an ordered
  task keeps both its number and its check mark. A plain item has no checked state and keeps its
  old output; ordinary paragraphs, links, fences, lists and tables are unchanged.
- Modern HTML blocks have empty display text, so a click on one showed the rail and copied
  nothing. An HTML block now copies its trimmed display text, falling back to its trimmed raw
  source when that is empty; a whitespace-only source copies nothing.
- A rule, a blank row, a checkbox token and an empty block copy nothing, because a click on one
  is not a request for a line of dashes.
- The newest answer copies only after its reveal completes. The pointer rail still follows the
  partial block, but the copy guard returns no text until playback is done. Older answers are
  already complete and keep their normal copy behavior. The guard sits at the answer-copy
  boundary, separate from markdown token conversion.
- A click that ends a text selection is not a click on a piece of an answer. The selection is
  already set when the handler runs, measured with a drag across a block, so the guard the badge
  carries holds here too, and a reader who drags to copy by hand is not handed a second copy on
  the way.
- A terminal with the mouse turned off has `Ctrl+Shift+C` and the "Copy the whole side thread"
  command palette action. The footer's `copy thread` action remains available, and all three
  whole-thread paths use the same selection guard and the same success or failure feedback.

### The rail under the pointer

A vertical rail appears in the gutter left of the block the pointer is on, so the piece a click
would take is the piece the reader sees marked. It is the same glyph a question's rail uses
(`RAIL` in `src/rail.ts`), because the two rails are the same kind of thing: a line that says
what the row belongs to. The tone is not the question's: the accent already means "this is what
you asked", so the answer's rail is drawn in `text.muted`, the tone the footer and the counts
are drawn in, and a reader never has to tell two accents apart.

The evidence was taken with the same renderer, a 60-cell terminal and the same mock mouse.

- The rail costs no width. The answer already had two cells of left padding, and they became one
  cell of rail and one of padding: the markdown measured 55 cells wide at x 2 with the rail and
  without it, and every block kept its row and height.
- The rail never makes the row taller. It draws `top` blank lines and then one line per row of
  the block, and `top` plus the height is never past the block's own bottom, so the answer's
  height is the height it had before the pointer arrived.
- The hover is a signal of the block's row and height compared by value, so a pointer moving
  inside one block redraws nothing.
- The pointer is read from the event's cell coordinates, and not from the renderable whose mouse
  out was reported. The order is measured: moving from one block to the next sends the next
  block's `mouse move` first and the previous block's `mouse out` second, so a handler that
  cleared on the out alone would blank the rail under a pointer that had just arrived. The out
  resolves the row from the same coordinates instead, which leaves the rail on the block that is
  really under the pointer, and clears it only when the pointer is outside the answer's own
  frame, carriage to the wider row of the turn included.
- The wheel clears the rail, because a scrolled transcript moves the block out from under a
  pointer that has not moved.
- A drag that selects text moves the pointer over the blocks too, so the rail is held off for the
  whole of it: the handler reads the selection before it reads the row, and a selection that is
  being dragged or that already holds text leaves the rail down. Measured with a press, a move
  across two blocks and a release: `isDragging` is true through the drag, the selection keeps its
  text after the release, and the rail stays down until a click clears the selection. The click
  that would copy is held off by the same guard, so a selection is never mistaken for a copy of
  the block, and the quick prompts are held off by it as well.

## The answer as it arrives

The guard, played memory, text boundaries and step arithmetic live in `src/playback.ts`, behind
`createAnswerPlayback` and its `AnswerPlayback` interface. The dialog passes a session id and a
timer and consumes `text` and `revealing`; while `revealing` is true it hands the newest turn's
identity to the reading state machine. `test/playback.test.ts` holds the rules and the shipped
regressions.

`session.generate` returns the finished text in one response, so the newest answer is written out
on a timer rather than streamed. The reveal advances by grapheme cluster when `Intl.Segmenter` is
available. The fallback uses code points, which keeps a UTF-16 surrogate pair whole. With Bun's
segmenter, combining characters, emoji sequences and CJK text stay intact at every tick. An answer
of ninety graphemes or fewer reveals one grapheme per tick. A longer answer is distributed over
exactly ninety tick positions: with `n` counting from one on the arrival tick, the visible boundary
is `ceil(length * n / 90)` graphemes, capped at the full length, so the answer is whole at tick
ninety. The old per-step size `ceil(length / 90)` made answers of 91 to 179 graphemes advance
two at a time and finish in 46 to 90 ticks, and jumped at each multiple of ninety; the ceiling
distribution holds the same sixteen millisecond cadence and ninety-tick duration across every
length. The first chunk lands in the same tick the answer arrives.
`test/playback.test.ts` pins one grapheme per tick at 5 and 90 graphemes, the boundary at 91, 100,
179, 180, 181 and 900 graphemes across exactly ninety ticks, and the existing Unicode, trimming,
once-only and release rules.

Only the newest turn is written out again. The dialog memoizes the mapped turn collection, and
only the newest answer reads the reveal signal. Older turns render from their stable answer
values. A window reopened over a thread draws every turn whole, so a half-revealed answer never
leaves markdown's control characters on screen.

Each tick appends only the newly visible graphemes. The playback module keeps the raw text and its
trimmed display value, so whitespace at a chunk boundary does not disappear from the next chunk.
This keeps the work proportional to the text that changed instead of rebuilding every older
answer on every tick.

The reveal is paid once per answer. The newest turn is written out whether the window was open
when it landed or opened afterwards, and the plugin remembers which answers it has played, so a
window closed midway and opened again draws the rest at once. A turn that was played before is
never played again. `releasePlayback` removes the session's entry when the host reports a session
deletion, and the thread lifecycle calls it beside the state cleanup.

The trap is that the effect behind the reveal runs on every write to the side state, not only
when the turn count changes. An answer lands as two writes, the turn itself and the spinner going
out, and a probe put them two milliseconds apart. The first started the play at fourteen
characters and the second, reading the answer as already played, drew all twelve hundred at once.
The playback module therefore remembers the turn it is playing and returns early for later runs
over the same one. Its played memory lives beside the pacing in `src/playback.ts`, keyed by
session id, because a fresh window has to know what an earlier one played for that session and a
different session must start its own play.

The reveal is also what keeps the markdown of a finished answer right. A later write rebuilds the
list block, and the block picks the syntax style up on the way, which is the case described above.
When the reveal completes, the streaming state clears and the host parses the finished answer as
final Markdown.

### The long-thread benchmark

`scripts/benchmark-playback.ts` uses a fixed thread of 256 turns. Each older answer has 2,048
characters, the newest answer has 8,192 characters, and the run performs 90 reveal ticks. The
legacy mode reads every turn through playback on every tick. The default mode reads only the
newest turn, which matches the window after the change.

The measurements below were taken on Windows with Bun 1.3.14 on 2026-11-27. Each row is the
median of three runs. The before row was recorded before implementation with
`bun scripts/benchmark-playback.ts --legacy`. The after row uses
`bun scripts/benchmark-playback.ts`.

| Run | Median elapsed | Answer reads | Turn mappings |
| --- | ---: | ---: | ---: |
| Before, legacy all-turn render | 60.888 ms | 23,042 | 69,123 |
| After, visible newest render | 4.701 ms | 92 | 0 |

The benchmark records work and elapsed time. It is not a timing threshold in the unit suite.

## Holding the question at the top

The machine below — the hold, the sticky-scroll switching, the manual-scroll release, the notice
and the reading position restored on reopen — lives in `src/reading.ts`. The dialog builds a plain
numeric scrollbox adapter and consumes its `view`. The frame callback receives the identity of the
answer currently being revealed, and nothing while no answer is being revealed, so the hold can
follow one answer to the next. `test/reading.test.ts` holds the rules.

The transcript follows the bottom, which is what a reader wants while a short answer is written
out: the newest rows stay in view. A long answer is the case that breaks it, because the
following pushes the question it answers out of the window while the reader is still on it. The
window therefore follows the growth until the question's first row reaches the top and then
stops there: the reader reads the answer under the question that asked for it, and the rows that
do not fit wait below under the footer's `↓ n below`.

- The hold is the window's own scroll position, not the scrollbox's sticky bottom.
  `stickyStart: "bottom"` is applied again by `recalculateBarProps` on every content size change
  (`@opentui/core`, `ScrollBoxRenderable`), so the sticky bottom would push the question out
  again on the next tick. The terminal window turns `stickyScroll` off when the hold starts
  and back on when the play ends, and a position that is not the bottom leaves
  `_hasManualScroll` set on the way back, so turning it on does not snap the view down to the
  last row.
- The position is the newest turn's question box measured inside the content, `scrollTop +
  screenY - viewport.screenY`, because `screenY` carries the parent offsets and the content's own
  `translateY` of `-scrollTop` (`Renderable.updateLayout`), so the difference survives the
  scrolling. The hold is `min` of that offset and the furthest the transcript can scroll: a thread
  that fits is followed to the bottom, and one that does not is pinned at the question's first row.

- The hold runs on the renderer's `frame` event, which is emitted after the root's layout pass
  (`CliRenderer.loop`), because the reveal's own effect runs before layout and would read the
  content height and the box's `screenY` one tick behind.
- The hold belongs to a specific answer identity. A change from one answer identity to another, or
  from no answer to an answer, starts a fresh hold for the newest question when the reader is at
  the bottom or was already holding the previous answer, and clears the manual-scroll release for
  that answer; the last observed identity becomes empty and the hold ends when nothing is being
  revealed. A second answer whose reveal starts while the first is still playing therefore gets
  its own fresh hold, even when the previous hold moved the reader off the bottom or they
  hand-scrolled during that reveal.
- A reader parked above who was neither at the bottom nor holding the previous answer is reading
  an older answer and is told what arrived below instead, so a window that moved for them would
  fight the transcript they chose to read.
- A turn of the wheel or a scroll key lets go of the hold for that answer, so a reader who starts
  scrolling during the second and a half of the reveal is not pulled back on the next tick. The
  next answer has a different identity and clears the release for its own fresh hold.
- Reaching the bottom by any path clears the new-answer notice and advances what has been seen,
  so the notice describes only content still below the fold. The frame pass reconciles the
  at-end state as well as `onScroll`, because the viewport can arrive at the end without a
  scroll callback that sees the final position.
- The wheel handler defers its read to a microtask because OpenTUI's `onMouseScroll` fires
  before the scrollbox applies the wheel movement; reading `scrollTop` in the handler sees the
  pre-scroll position and misses the bottom. The microtask reads the post-scroll position and
  updates the notice and the above/below counts from it. Keyboard scrolling and clicking the
  new-answer label move the viewport synchronously and call the reading seam directly after the
  move.
- Asking from the window brings the transcript to the end, because after a held answer the reader
  sits at that answer's question: the question just asked would otherwise be written below the
  fold, and the answer to it would follow it out of sight. The scroll-to-end counts as a hand
  scroll for the old answer; the next answer's different identity clears that release and starts
  the normal hold.
- Zero turns on open means no turns yet, not a cleared thread. An empty transcript clears the
  saved reading place, the seen count and the new-answer notice only when it follows a transcript
  that had turns, or through the explicit clear action; the clear action resets the saved place
  before the turns disappear. Opening a window with a failed first question or a pending queue and
  no completed turns therefore keeps the saved place, and restoration waits until the transcript
  is at least as tall as it was when the place was saved, just as it does for a thread with turns.
  A transcript that settles at a real shorter height restores the place against the new layout
  instead of waiting forever: a place saved at the bottom goes to the new bottom, which is the
  maximum scroll position rather than the raw scroll height, and any other saved top clamps to
  that same maximum scroll position, then the saved place clears. A transcript that fits the
  viewport settles on the first real measurement, while a zero height or a height still growing
  between frames keeps waiting. The measurement keeps the last shorter height so a repeated
  height settles while a height still growing upward waits for the next frame. Without that
  settled-shorter path a wider desktop window or a smaller zoom re-wraps the thread shorter and
  leaves the place pending forever, which keeps the desktop frame loop requesting frames and
  blocks bottom following.

The desktop transcript has no native sticky bottom, so its frame loop asks the shared
`followDecision` in `src/reading.ts` before scrolling to the bottom: only a reader who was
already at the end, a transcript that actually grew since the previous frame, no held answer
and no pending saved place justify a bottom scroll. Turning `stickyScroll` back on when a
reveal completes is not a reason to jump, so a long answer stays at the question it was held
at after the reveal ends and the rows below the fold stay under the footer's `↓ n below`. A
short answer that fits still clamps the held position to the furthest scroll and reaches the
bottom, so it keeps following. A reader parked above, a hand scroll that moved off the bottom
during a reveal, and a saved reading place waiting to be restored all block a bottom scroll. A
settled shorter place clears the pending restore, so the frame loop stops requesting frames
once idle and a later grown transcript follows the bottom again. A frame with nothing to follow
or restore does not write an unchanged scroll position.
`test/reading.test.ts` holds the follow decision and the desktop frame scenarios: a long answer
held through reveal completion, a short answer following the bottom, a parked reader, a
hand-scroll release, a second answer starting while the first is still revealing, and a fresh
hold for the next answer.

## The footer row

The four modes, the key table and the tier fitting live in `src/interaction.ts`, and the
whole-row fitting lives in `src/footer.ts`. The footer measures the panel and asks for the copy
label, hint tier and right notice that fit together; the dialog builds its keymap from the same
table, so a bind and the hint that names it are one entry and cannot drift apart.
The session command that opens the window binds the same `SESSION_OPEN_BIND` the list key uses,
so the key named in the window and the key that opens it cannot part.
`test/interaction.test.ts` holds the table and the fitting.

One row, one job. While a clear waits for its second press the row is the question and nothing
else, because a warning read beside four hints is not read at all. The warning itself is fitted
whole: `clearLabel` in `src/footer.ts` uses the long wording
`delete again to clear N questions · esc keeps them` when it fits with the footer padding, then
the short `delete again to clear N`, then the minimal `delete again`. No wording is cut mid-word:
at twenty cells the panel shows `delete again`, at thirty and forty-four the short wording, and
at sixty and eighty-eight the long wording.

The hints are fitted to the panel rather than abbreviated, because `pgup` is a word the reader
has to decode. The whole composed row is fitted, not only the hints against the room left over:
`footerRow` composes the padded copy label, the separated hints and the right notice with a
three-cell gap between present parts, and returns a row no wider than the panel. The panel's
width is measured from the dialog's root box. Hint tiers keep their existing priority and drop
order, and the first tier that fits beside the full labels is drawn; the shortest tier names a
single key, and a panel too narrow even for that gets no hint at all.

When the full row does not fit, the whole-row fit gives way in a fixed order. Hints go first as
before, then the full new-answer notice `↓ n new answers, click to read` compacts to
`↓ n new`, which keeps the count, stays clickable and jumps to the end with the same highlight.
The rows-below notice `↓ n below` is already compact for ordinary counts. At the twenty-cell
supported width the right notice has thirteen cells after padding and the gap, so a count whose
compact wording exceeds that budget drops the trailing word instead: `↓ 100000 below` becomes
`↓ 100000` and `↓ 10000000 new` becomes `↓ 10000000`. The arrow and count stay, and the notice
stays clickable. If the row still does not fit, the whole-thread copy label is omitted. Omitted
labels reserve neither text nor gap width, so the remainder keeps its shape. A notice too long
even alone is dropped rather than clipped. At eighty-eight cells the wide wording and hint tiers
are unchanged; at sixty the copy label and full notice stay without hints; at forty-four and
thirty the compact notice stands beside the copy label; at twenty the copy label is gone and the
compact notice alone fits. The keyboard and command-palette whole-thread copy paths remain
available when the label is omitted.

A label or hint is never cut short. OpenTUI lays each text out at its own width, so a row that
runs past its room does not clip, it overlaps: a phone-sized terminal gave the dialog about
fifty cells, which leaves the footer twenty-six beside `nothing to copy`, while the two-hint
tier needs forty-two. The screenshot that showed it read `nothing to page up/ scrolldele clear t`.
That arithmetic is in `src/footer.ts`; the tiers and their fitting are in `src/interaction.ts`,
and `test/interaction.test.ts` holds both. Its width cases at 20, 30, 44, 60 and 88 cells run
every mode and both copy labels with full, compact and rows-below notices, assert the composed
row never exceeds the panel, assert omitted labels add no gap, pin the clear-warning wording at
each width, and cover large counts at the compact-notice boundary.

A hint earns its cells only when the reader cannot reach the key by habit. The wheel is the mouse,
`PageUp` and `PageDown` turn a page in every pane a terminal draws, `Enter` sends a line in the
host's prompt and in the composer this window puts in the same place, and `Up` recalls a line
wherever a prompt keeps a history; a row spent on those names the keys a reader would try first.

`ctrl+home/end jump` is the opposite case, and the row names it. In the host's own prompt `Home`
and `End` walk the messages only while nothing is focused, and the focus here is always in the
composer, where the same keys belong to the field's ends. A reader who wants the top of a long
answer presses `Home`, gets a cursor at the start of a line, and concludes the window does not
jump at all. It appears only while the transcript runs past the window in one direction or the
other, because a window that holds the whole thread has nowhere to jump and the hint would name a
key that does nothing.

The rest is what the window invented. `ctrl+up/down prompts` opens a list nothing else in the host
has, and it is named only over an empty composer, because the first keystroke closes the list.
`delete clear thread` drops the whole side conversation, which the row names only while no answer
is active, the field is empty and the quick list is closed, so the key stays a forward delete
otherwise, and only while the thread holds a turn, because `Delete` on an empty thread does
nothing. `enter queues` is the one version of the send worth saying: while a question is out the
press does not send, it queues the next one behind the answer that is arriving, and that is a fact
about the state rather than about the key. It is live only while a question is out, the composer
holds text and the quick prompt list is closed. While the list is open `Enter` chooses the picked
quick prompt, so the row does not claim a queue and the queue hint disappears; closing the list
brings it back. The composer's own submit still queues as before when the list is closed.
`enter retry` names the recovery action while a failed queue is paused and the composer is empty.
The row gives up the clear first, then the jump, then the list, while retry stays beside the
remaining hints until only the jump fits.

`ctrl+shift+c copy thread` gives the whole-thread copy a keyboard path when the mouse is disabled.
The same table entry appears in the command palette as "Copy the whole side thread". The host's
default keybind tables at OpenCode v2.0.19, v2.2.5 and the current development source contain no
`ctrl+shift+c` binding. The dialog's modal layer can therefore take it ahead of the focused
composer. The copy action checks the shared selection guard before it writes, so a mouse release
over `copy thread` leaves the selected text for the host's own copy-on-select handler. The
desktop footer click and command-palette copy check the same shared decision: the desktop tracks
pointer drags beside the DOM selection, so an active drag or a held selection blocks copying
there too.

The `queue` entry in the table carries no keymap command of its own: `Enter` is already the
composer's submit, so the dialog leaves that intent a no-op and the field does the work. The entry
stays in the table because the table is the one source for both the binds and the hints that name
them; a hint built outside it would be a second copy that could drift.

The header carries `esc close` in every mode that fits the panel at all, so the row spends
nothing on the escape.

An eighty-eight-cell panel reads as follows in the running window:

- empty composer, nothing out, a thread to clear and text above or below:
  `ctrl+up/down prompts · ctrl+home/end jump · delete clear thread`
- empty composer, nothing out, an empty thread: `ctrl+up/down prompts`
- text in the composer, a thread to clear and text above or below:
  `ctrl+home/end jump · ctrl+shift+c copy thread`
- text in the composer, an empty thread and a transcript that fits: no hints
- empty composer, a question out: `ctrl+up/down prompts · ctrl+home/end jump`
- text in the composer, a question out: `enter queues · ctrl+home/end jump · ctrl+shift+c copy thread`
- empty composer, a failed queue paused: `enter retry · ctrl+up/down prompts · ctrl+home/end jump`

The row gives up its hints from the tail. The copy hint goes first, then the clear, then the jump,
then the list, because the copy action is also named in the readme and the list is what an empty
composer is for. Retry stays beside the remaining hints until only the jump fits. A phone-sized
panel that fits one of them keeps `ctrl+up/down prompts`.

The composer's text is read on the renderer's `frame` event rather than from a signal, because the
host's textarea reports typing and nothing else: a recall, the draft put back at mount and the
submit that empties the field all write it without a word, and a row that trusted the typing alone
would name the ask under an empty field.

A reader parked above the newest answer is told what arrived below and offered the way down,
because `stickyScroll` follows new content only from the bottom and the transcript deliberately
does not move for them. The notice stays clickable in both full and compact form, and a click
jumps to the end. Reading by hand clears the notice, so the footer never nags a reader who has
already found the answer themselves.

## The queue behind the window

The lifecycle below lives in `src/thread.ts`, behind `createSessionThread` and its
`SessionThread` interface. It covers one request in flight, a queue that outlives the window,
a clear that keeps pending work, an explicit pause after failure, and a deleted session calling
its request off. The answer generator and the session-deleted event are adapters injected at
its seam, and the per-session registries for in-flight answers and draining loops are internal.
Played memory is keyed by session id in `src/playback.ts`, and the thread calls `releasePlayback`
through an adapter when that session is deleted. `test/thread.test.ts` holds the rules.

One request runs at a time per session. Questions asked while one is out go out together as the
next one, numbered by `thread`, so they are answered as a list rather than as one run-together
question.

Drafts and reading places return through `remember`. A session with no side-state entry takes no
entry and publishes nothing when its draft is empty, whatever reading place is passed, so opening
and closing an unused fresh window leaves no residue. A non-empty draft still creates an entry,
and an existing entry still updates its draft and reading place, including a zero-turn failed or
pending session whose saved place must survive reopening. Remembering the same draft and the same
reading measurement publishes no redundant update; reading places compare by value on `top`,
`height` and `scrollHeight` through the shared `sameReading` helper in `src/reading.ts`, which
also backs reading-view equality. `test/thread.test.ts` covers these remembering rules as well
as the queue lifecycle.

The loop drains the queue once more on its way out, because a question asked in the tick between
the last answer and the end of the loop finds the session busy, lands in the queue, and would
otherwise be sent by nothing. The extra drain runs only while the queue is not paused.

The queue outlives the window. A close ends the view alone, because a question that was asked is
not un-asked by closing the view, and the loop keeps draining while no window is up, so every
question asked is answered whether the view is down or not. The header counts what waits, so
nothing leaves silently with the frame.

An arriving answer raises the window only when the reader is in the session it belongs to, because
a reader who moved to another conversation chose that conversation and should not be pulled back.
The raise runs after the turn is stored and in its own failure boundary: a raise that throws is
swallowed and leaves the stored answer, the queue and the pause alone. An answer that lands in another
session waits to be read, and the badge is the sign of active, pending or failed work while it is
outstanding; the reader opens that window from the badge while it shows, or with `Ctrl+Up` or the
command.

An empty answer or an exception stores the failure and puts the original failed batch back at
the front of `pending`. The separate entries stay separate, so a retry sends the same numbered
batch rather than one question with embedded newlines. The state also carries `paused: true`.
No later question starts automatically, and opening the window neither dismisses the failure
nor bypasses the pause.

A new question or an explicit retry clears the failure and the pause, then drains the preserved
queue in order. A failure in the window's own session stays in the transcript. A failure in a
closed window or another session stays stored for that session, and the badge stays visible
for active, pending or failed work. A deleted session calls its request off, releases its playback
memory and is not reported, because there is no conversation left to answer about.

Opening a window is a transaction of its own. The plugin marks a session's window open only after
the host accepts the dialog and its presentation options. If either call throws, the marker is
cleared and the dialog is cleared only when this attempt opened it, because `dialog.clear()` closes
whichever dialog is active and a throw from `show` may have opened nothing. The error is
swallowed, and the session's stored failure, its retry question and the paused queue are left
alone, because a window that did not open says nothing about the question that failed. No
open-window marker is left behind, so the badge and the command remain usable.

## What the window says

The header is fitted to the panel the way the footer is, because a row wider than the panel
does not clip, it wraps: a phone gave the dialog about forty-four cells and the title came out
as `bt` above `w`, with the count wrapped between them and `esc close` cut to `esc clo`.

`src/header.ts` builds the row as a list of cells, spacers included, so the width it measures is
the width the row draws, and it takes the first list that fits. A panel of forty-four cells
keeps the title, the full marker and the escape hint in forty-one cells. The order in which the
cells give way is under "Reasoning in a side answer", beside the reasoning cell that joins them.

The model name appears in the thinking line above the active answer, read from the session the
window belongs to, because `session.generate` is answered by that session's model and the
prompt's own selection follows the route the reader may have walked away from. The header carries
no model cell. The displayed name and the reasoning resolution both find the same catalogue entry
for the session's model. The terminal adapter in `src/session-model.ts` feeds the pure
located-model rule in `src/reasoning.ts`; the desktop adapter in `src/gui-model.ts` and the
server hook in `src/index.ts` share only `modelEntry` with that rule and re-implement the
location-first catalogue fallback asynchronously. A catalogue entry selected from the
session's location list, or from the default list when the session lookup fails or returns no
location, or when the location catalogue lookup fails or returns no list, supplies the name; a
present location list that lacks the model is not replaced by the default list, and a model the
catalogue does not know falls back to the session's model id for display only.

A failed request keeps its title, message and question in the transcript. The `retry question`
label and `Enter retry` in the footer are enabled only while the queue is paused and the composer
is empty. Asking a new question is the other recovery path, and the placeholder says that it
resumes the queue. A selection drag holds both retry paths off, like it holds the quick prompts
and answer copying off.

The spoken-message count a turn is compared against counts `user` and `assistant` entries. The
terminal scans the session's cached message list (`context.data.session.message`), and
`src/window.tsx` memoizes `sessionMoved` once per side-state change and shares that value across
every rendered turn, so each turn's `gapBelow` reads the shared boolean instead of rescanning
every message on every turn. The desktop half has no reactive message cache and walks every page
of `client.message.list` through its next cursor as described under "The desktop GUI half"; its
dialog memoizes `movedSinceLast` once per side state and transcript the same way. The pure
`movedSinceLast` and `gapBelow` rules in `src/state.ts` and the divider logic stay unchanged.
Typecheck and the manual long-thread pass cover the timing; as with other timing work in this
repository, the unit suite adds no timing threshold.

## The dialog helpers shared by both windows

The reveal timer and newest-answer text selection, clear-confirmation timer wiring, mode
derivation, placeholder text, thinking-line wording, retry and clear availability, selection
decision and the question action flows live once in `src/dialog.ts`; reading equality and the
follow decision live in `src/reading.ts`, `timeoutTimer` in `src/confirm.ts`, and the quick-list
key decision in `src/quick.ts`.
`createAnswerReveal` returns the playback, `answerText` and `playingTurn`, so both windows read
the same newest-answer value; `createDialogClearConfirm` supplies the timeout-backed timer;
`dialogMode`, `dialogPlaceholder`, `canClearThread` and `retryAvailable` own the pure derivations
both dialogs used to copy. `canClearThread` lives in `src/interaction.ts` beside `retryQuestion`
and `unmodifiedDeleteKey`; `src/dialog.ts` re-exports both predicates, and the clear binding,
its hint and the desktop dialog consume them, so the terminal and desktop cannot drift and there
is no circular import. `selectionActive` is the shared selection decision: the terminal feeds it
the renderer's dragging flag and selected text, while `src/gui/selection.ts` tracks DOM pointer
drags and reads `window.getSelection()`. The question flows `askQuickPrompt`, `submitQuestion`
and `retryFailedQuestion` own the disarm, browse reset, list close, scroll and ask/retry order;
`quickListDecision` and `applyQuickDecision` own the quick-list Escape, arrow and plain-Enter
decisions, the modified-Enter pass-through and the composing-event opt-out, and both dialogs
consume them. `submitQuestion` returns before every step when the trimmed question is empty, so an
empty or whitespace-only composer leaves the clear warning, quick list, recall browse state,
scroll position, new-answers notice and held reveal untouched, while an empty `Enter` still
reaches `retryFailedQuestion` first in both windows because retry runs ahead of submit. Clearing
the composer field belongs to the shared `submitQuestion` flow after that guard: a non-empty
submit clears the field and typed state and then disarms, resets recall, closes the list, scrolls
and asks, while a whitespace-only submit leaves the field text and typed state untouched because
neither renderer clears the field before the shared guard runs. The
imperative dialog orchestration lives once in `src/dialog-controller.ts`, including the
selection-guarded whole-thread copy, deferred composer focus and draft restore on mount, and the
answer-count effect binding, with `src/terminal-controller.ts` and
`src/desktop-controller.ts` supplying the terminal and desktop field, scroll, frame and keyboard
adapters. The terminal and desktop dialog components are thin JSX composition over those
controllers and the render-only view modules (`src/terminal-*.tsx` and `src/gui/view.tsx`). No new
dependency is introduced; the shared module uses the Solid primitives both halves already use.
`test/dialog.test.ts` holds the helper outputs, action-flow order and unmodified-`Delete`
predicate, `test/reading.test.ts` holds `sameReading`, `sameReadingView`, the follow decision and
desktop frame rules, `test/quick.test.ts` holds the key decisions including IME composition, and
`test/interaction.test.ts` holds the shared clear predicate beside the existing playback,
reading, confirmation and interaction coverage; typechecking covers both JSX projects.

## Reasoning in a side answer

The header carries one cell that says whether side questions are sent with reasoning, and a
click on it flips the setting. `src/reasoning.ts` decides what a request carries,
`src/contract.ts` carries the value between the two halves, and `src/index.ts` applies it.

The header asks about the same full model entry the server hook reads, resolved from the window's
session: `data.session.get(sessionID)?.model` names the model and
`data.location.model.list(location)` carries its package and compatibility. Both halves resolve
that entry the same way: the terminal through the pure located-model rule in `src/reasoning.ts`,
the desktop through `modelEntry` with the location-first catalogue fallback written
asynchronously in `src/gui-model.ts`. They read the session's location first. A missing or
failed session lookup uses the default catalogue, and a location catalogue lookup that rejects or
returns no list also falls back to the default catalogue. A present session-location list that
lacks the model does not fall back to the default list, so the located entry is missing and the
model is unsupported. The server hook resolves the session's location with `session.get` before it
reads the catalogue with `model.list`, applies the same fallback, and reads the same entry as the
header. The reasoning resolver uses only that located catalogue entry, never a compact model ref:
a model the catalogue does not know has no reasoning entry, so
the header reads `reasoning n/a` whatever the setting and the toggle does nothing, and the server
hook likewise applies no option when the entry is missing. The displayed model name shares the
same lookup and falls back to the session's model id on a catalogue miss for display only.

The setting lives on the server because the terminal half outlives nothing. A window closes, a
terminal restarts, a reload rebuilds the terminal half with its signals at their defaults, and a
value kept there would be lost at each of those points. The server half is set up once per host
process, so it holds the value while the host runs, and `context.storage` keeps it under
`btw-followups.reasoning` for the next start. The value is global rather than per session
because it is a choice about what a side answer may cost, and a reader who made that choice
does not want it back on in the next session. A missing or malformed stored value reads as off, so
a fresh install starts at the cheapest answer its model allows and the reader opts in to the
session's own reasoning. Writes to storage are serialized and update the in-memory value only
after they succeed, so a rejected write leaves the previous setting in both places and concurrent
toggles land on disk in the order they were asked.

A rejected initial storage read does not fail plugin setup. The server catches the rejection and
starts with reasoning off, so the `/btw` command, the badge, the generate hook and the RPC still
register, ordinary session generation stays untouched and side questions are handled with
reasoning off. A later RPC write still persists to storage and updates the in-memory value, so
the plugin recovers without a host restart; a rejected write keeps the previous setting and the
next write succeeds.

The two halves meet at `src/contract.ts`, a third package export that both import. Its `get`
takes an empty object and its `set` takes `{ enabled: boolean }`, and both shapes set
`additionalProperties: false`, so a field added on one side fails the typecheck on the other
instead of drifting. The release smoke imports every entrypoint, so a package that loses the
contract fails before publish rather than at the first toggle.

The hook reads the marker. `MARKER` in `src/prompt.ts` is the first sentence of every side
question, `isSideQuestion` tests it with `startsWith`, and the server hook checks the last user
message's text part before it touches anything. Reading the marker is the identification the
window already relies on, so no protocol field and no hidden token is needed. The prompt stays
byte for byte what the model saw before the toggle, and a transient generation call from another
plugin, which carries no marker, is left alone. The hook returns at once while the setting is
on, so a reader who turned reduction off sends exactly the request the plugin sent before.
The hook reads the setting once when it starts, so a toggle during an in-flight session or
catalogue lookup does not change the value a request was prepared with. Reading the model
catalogue is best effort: a failed lookup leaves the host's options untouched and the side
question still goes out.

The model's own catalogue entry decides first. A model the host lists carries variants, and a
variant whose settings turn reasoning off is the host's own statement of how to do it for that
model: `reasoningEffort: "none"`, `thinking: { type: "disabled" }`, `thinkingConfig` with a zero
budget, `reasoning: { enabled: false }` or `enableThinking: false`. When such a variant exists the
side request carries that variant's settings, because a gateway model such as `hy4-flash-free` has
an off variant while its protocol name alone would leave the table guessing.

A catalogue with no off variant can still name a cheaper reasoning level. The effort values are
ordered `none`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`; a disabled thinking block
and a zero thinking budget are off, and an explicit `includeThoughts: true` with a `thinkingLevel`
is a reduced level, as `gemini-4-argon` lists. The cheapest level the catalogue lists wins even
when a more expensive one comes first, and the whole variant's settings go out with the request so
a field that variant needs is not dropped. DeepSeek V4.1 Flash Free lists `low`, `high` and `max`,
so a side answer asks for `low`. A catalogue whose cheapest level is `high`, `xhigh` or `max` is
unsupported: sending its default level back would change nothing the reader can see. The table
below answers only a model whose catalogue lists no usable off or reduced level, so the catalogue
names the level whenever it can.

The fallback table is best effort and protocol based. Each row is the option the protocol schema
in `@opencode/ai` declares, not a guess from the provider's name, and `test/reasoning.test.ts`
holds the rows:

- Anthropic and Anthropic-compatible endpoints send `thinking: { type: "disabled" }`. The
  `anthropic-messages` protocol declares `"disabled"` in the thinking type union, and an
  endpoint that speaks that protocol accepts the same field.
- OpenAI, Azure, xAI, Mistral and Copilot models send `reasoningEffort: "none"`, but only for
  a model id the table knows to reason and to accept that value: a non-Codex `gpt-5.x` id such
  as `gpt-5.1`, `magistral`, `mistral-large` and `grok-3`/`grok-4` today. The effort enum in
  those protocols carries `"none"`, which is the documented value for an answer with no
  reasoning, and a model without reasoning such as `gpt-4o` rejects the field, so it is
  unsupported instead.
- Gemini models send `thinkingConfig: { thinkingBudget: 0, includeThoughts: false }`. A zero
  budget is the off value the protocol documents for the models that accept one, and
  `includeThoughts` false keeps thought text out of the reply. The budget arrives with Gemini 2.5,
  so an older id is unsupported.
- Cohere and Z.ai models send `thinking: { type: "disabled" }`, the value `cohere-chat` and
  `zai-chat` both declare, and only a model that has the field: `command-a` and GLM 4.5 or later.
- Alibaba models send `enableThinking: false`, the boolean `alibaba-chat` declares, and only a
  Qwen 3 model carries it.
- Venice models send `reasoning: { enabled: false }`, the flag in `venice-chat`.
- Bedrock sends `thinking: { type: "disabled" }` for a Claude model that has a thinking block,
  because `bedrock-converse` says that value applies to Claude models alone.

The Claude matcher accepts both naming orders the providers use. Anthropic and Bedrock name Claude
3.7 with the version before the family, as in `claude-3-7-sonnet-20250219` and the Bedrock id
`anthropic.claude-3-7-sonnet-20250219-v1:0`, while Claude 4 and later name the family before the
version. Both orders are recognized for Anthropic and Bedrock, with either `-` or `.` in the
version, and both resolve to the disabled-thinking option above. Claude 3.7 is the oldest
supported Claude: older models such as Claude 3.5 have no thinking switch and stay unsupported so
the plugin never sends an option they reject. Claude 4 and later ids and Anthropic-compatible
endpoints keep their existing behavior and payloads.

The family comes from the model's package first and from the provider id second, because a
gateway serves another vendor's model under its own id. A Claude model reached through the
`opencode` provider is answered by the Anthropic protocol, and the package names that protocol.
A model with no package falls back to its id, and an id that names no known family is
unsupported.

Some models stay unsupported on purpose. A catalogue whose cheapest level is `high`, `xhigh` or
`max` has no cheaper answer to send, and a model with no usable reasoning variant is not helped by
a guess from its name. In the fallback table, a Bedrock model that is not Claude has an effort list
of `high`, `low`, `max`, `medium` and `xhigh` with no off value, and an o-series, base `gpt-5`,
`gpt-oss`, `gpt-5.x-codex` (such as `gpt-5.1-codex` or `gpt-5.1-codex-mini`) or DeepSeek
reasoner model reasons whatever the effort says, so the table returns unsupported instead of an
option the provider would reject. The `effort` matcher therefore excludes any `gpt-5.` id
carrying `codex` from its `gpt-5.x` row, while `gpt-5.1` and other non-Codex ids keep
`reasoningEffort: "none"`. The catalogue still decides first, so a Codex model with its own off
variant or cheaper reduced variant keeps that variant, and `requireReasoning` still makes it
unsupported. `test/reasoning.test.ts` holds the Codex ids unsupported under the OpenAI and
OpenAI-compatible packages, their catalogue off and reduced variants, the `requireReasoning`
case and the supported `gpt-5.1` row. A model id the table cannot place inside a known family
is unsupported for the same reason: an option is sent only to a model the table can name. A
model whose catalogue entry sets `requireReasoning` is unsupported for the same reason, because
the field is required and cannot be turned off. An option a provider rejects
fails the whole request and costs the reader the answer, while an unsupported state costs only the
wait, so nothing is sent that the protocol schema does not declare.

The header reads `as is` when the setting is on for a model whose catalogue entry the header can
read, whatever that model's control, because `as is` says the plugin adds nothing and on a model
with no known control the request goes out unchanged either way. While the setting is off, a
supported model reads `off` when the catalogue or the table can turn reasoning fully off. A
reduced model reads `reasoning low`, `reasoning minimal` or `reasoning medium` from the level the
request carries: the header names the real value because a label that says `off` while the answer
still thinks has told the reader something false. The setting starts off, so a new install reads
`off` or the cheapest level the model lists rather than `as is`, and the click is the way to ask
for the session's own reasoning. On a model with no known control the header reads `reasoning n/a`
while the setting is off, because the header cannot claim the request turns reasoning off. A
session model missing from the catalogue has no entry at all, so the header reads `reasoning n/a`
whatever the setting and the toggle does nothing.

The wording `as is` rather than `default` or `auto` is deliberate. The side request uses the
session's model ref, variant included, so a session set to `high` sends `high` while the setting
is on. `as is` says the plugin adds nothing; `default` would name a level the request may not use,
and `auto` would name a decision the model may not be making.

The header cell is the only toggle. On a model with no known control, or with no catalogue entry,
the setting stays as it is and the toggle does nothing. The header after a reduced toggle names
that level too, so the change is described with the value that was sent.

The command palette action that toggled reasoning is deliberately removed. A palette action can run
with no window open and has no session to read a model from, so it could not act on the setting the
header describes and reported a false unsupported state instead. The cell resolves the model from
the window's session, and because the cell exists only while the window is open, the false "no
window, no model" report disappears with the action. On a panel too narrow to draw the cell there
is no reasoning toggle. That is accepted: the alternative was a command that cannot know which
session's model to inspect.

The header fits the reasoning cell the way it fits every other cell, and the cell gives way
early. With a count of `1 answered` and three rows above, the cells give way in this order: the
count, the wording of the state, the state itself, the notice of what is above, the marker's
full wording, the escape hint, the marker's number, and the title alone. The wording shortens
from `reasoning as is` to `reason as is` to `as is`, from `reasoning low` to `reason low` to `low`, and
from `reasoning n/a` to `reason n/a` and then `n/a`.
The count goes first because the transcript already shows how much has been answered. The state
gives way before the escape hint and the quick marker because the window is where both of those
are named, and dropping the cell costs the toggle itself. A panel 68 cells wide keeps `reason off`
and drops the count. At 54 the state is gone and the escape, the notice and the full marker stay,
and at 43 the marker still has its full wording beside the escape.

The toggle is a mouse up on the cell, the click the host sends. No key is bound, because every key
the window could take already means something to the composer or to the session, and a setting a
reader changes once does not deserve one. The label is drawn only while the cell fits.

The thread contract carries no reasoning value. `sendNext` in `src/thread.ts` calls the `generate`
adapter with the session id, prompt and abort signal alone, and the terminal adapter in
`src/tui.tsx` awaits `reasoningSettings.prepare()` before it calls
`context.client.session.generate`. The server hook then reads its stored setting when the
request arrives. Preparing the setting is therefore the one ordering seam: a question asked
before a flip and sent after it waits for the pending write before it goes out, so the server
applies the stored value the reader chose, and a request already in flight keeps the value the
server read when it arrived. Removing the unused boolean argument and `reasoning` accessor from
the thread adapter, and the thread tests that only asserted the ignored value, leaves queue
ordering, batch numbering, failure handling and the controller's prepare tests as the checks
that matter.

The terminal side owns the loading, writing and rollback order in one pure controller,
`src/reasoning-settings.ts`, with RPC read and write injected as adapters and
`test/reasoning-settings.test.ts` holding the rules. The controller starts one initial read of
the stored setting, reports changes through the header signal, toggles optimistically and
serializes writes, and prepares each generation. A failed initial read does not mark the setting
as confirmed off and does not announce a false value: the value stays unknown, and the load
remains retryable with at most one read attempt in flight at a time. Each toggle carries the next
sequence number, and only a write that still carries the latest number changes the header; a
superseded write updates the confirmed value alone. No clock is needed, because writes run in
order and the sequence number alone decides which toggle is still the reader's latest.
Preparing a generation waits for a read in flight, and when the value is still unknown after a
failed read it re-reads before writing or reporting the effective value. A successful retry marks
the setting known and updates the confirmed and displayed value, unless the reader has already
toggled. If the retry keeps failing, prepare proceeds with the current displayed value and does
not write storage, so the server keeps applying its own stored preference and the queue does not
hang. A toggle while the value is unknown after a failed read also retries the read first; a
successful retry flips that stored value, while an explicit toggle after failed retries still
writes the chosen value so the reader can recover control when reads stay broken. A successful write marks the setting known
too. Preparing a generation then waits for any pending write to settle before `session.generate`
is called, so the server's stored setting is the value the request was prepared with. A question
asked immediately after startup therefore waits for the stored setting instead of a default off,
and a click followed in the same tick by a send finishes its write before the request goes out.
The default off is never persisted over an unknown stored setting without a reader toggle, so a
fast question cannot rewrite a stored "reasoning as is". A toggle made before the load completes
marks the setting as user-chosen, so the late load response cannot overwrite the header or the
value. Writes run in the order the toggles were made so the last toggle wins, and a rejected
write rolls the header back to the last confirmed setting and leaves the write chain usable for
the next toggle. `test/reasoning-settings.test.ts` covers rejected read then successful retry
before prepare and before toggle, a retry that keeps failing letting prepare proceed without a
write, an explicit toggle while unknown writing the chosen value, rollback after a rejected write
while unknown, and the existing load-order, concurrent-toggle and rejected-write cases. The
server hook, storage key and RPC contract stay unchanged.

`src/reasoning.ts` carries no comment. Each row's reason is above, beside the protocol schema
that declares the option, and a comment in the module would be a second copy of that fact.

## The desktop GUI half

The desktop app loads a plugin's GUI as a prebuilt CommonJS bundle. The package exports it as
`./gui-experimental` (`dist/gui-experimental.cjs`), and a local plugin directory without
`exports` is read from `gui-experimental.cjs` at its root, as `@opencode/plugin/host` resolves
both forms. The host assigns the server plugin's id, so the GUI bundle declares no id of its own.
`scripts/deploy.mjs` builds the current bundle from the GUI sources into a temporary directory and
copies it beside the terminal sources in the config plugin directory, and `bun run deploy` runs
that command directly so a GUI build failure cannot stop the cleanup. `planDeploy` in the same
script is the pure comparison over source, built bundle and target snapshots, with the desktop
side grouped into one structured GUI plan; `deploy:check` builds the expected bundle in a
temporary directory and compares it with the target without writing to the target. When the
expected bundle cannot be built the command passes no built bundle to the plan: an installed
bundle is then an orphan, the check exits nonzero and reports `extra gui-experimental.cjs (no
current build)`, and normal deploy removes it instead of leaving it looking current. A directory
plugin without the bundle still runs in the terminal and simply has no GUI half.
`test/deploy.test.ts` covers a current copy, stale terminal sources, a desktop source change
changing the expected bundle, a stale orphan GUI bundle, an untouched target on check, deploy
replacing a stale bundle, and the CLI orphan check and removal when the GUI source cannot be
built.

The GUI entry is `src/gui/index.tsx`, a `Plugin.define({ setup })` from `@opencode/plugin/gui`.
The window setup runs once per desktop window and keeps its own threads in memory. The terminal
half keys a thread by the routed session id; the desktop half keys every per-session value
(thread and queue, spoken counts, open window, composer pill, copy target, playback memory) by
the cross-server `SessionRef.key`, because two servers can use the same bare session id. The
entrypoint carries the full session reference (key, bare id and server) from the routed session,
the composer pill and the palette commands, and compares the current session and decides the
raise-on-answer by that key. Session lookup, generation, model listing and message listing go
to the session's own server client with that server's bare session id; reasoning reads and
writes stay on the plugin server's `ctx.client` RPC. Deleted-session streams run per remembered
server, map a deleted bare id back to the remembered session key, and follow the same identity,
so deleting one server's session never forgets another server's equal id. Every host client is
read where it is used rather than captured during setup, because the built-in server can restart
while the window stays open and the host then hands out a new client. The reasoning adapters read
`ctx.client` on each read and write, session model, spoken-count and generation calls read the
server's `client` from the live server ref at call time, and each delete stream remembers the
client it subscribed with. Remembering a session, resolving a session client, a reasoning call and
a generation resync the delete streams: a changed client stops the old stream first, aborting its
subscription and retry sleep, then subscribes on the new client, so a deleted session is still
forgotten and its active request aborted after the restart. While a window is open, a short
interval checks every remembered server's live client; when the open session's server client
changes, it resyncs that stream and refreshes the session's model and spoken-message count, so
the header and delete handling follow a restart with no later user action. `test/gui-index.test.ts`
runs the entrypoint against a fake host with two servers, equal bare ids and separate clients to
hold routing, pill, copy, raise, deletion and isolation in place, a replaceable built-in client
whose old RPC read and event subscription fail before the restart to hold reasoning reads and
writes, model refresh, spoken counts, delete resubscription, clean old-stream stop and no old
retries on the new client while the dialog stays open, a client replacement with the window left
open to hold refresh and resubscription from the live check alone, and two concurrent windows to
hold per-window state apart. `src/listeners.ts` holds the shared handler set used by the delete
stream and entrypoint.
The main process evaluates the same bundle with inert
window-module placeholders, so the module top level touches no DOM and only `setup` is declared.
The GUI reuses `createSessionThread`, `createAnswerPlayback`, `createReading`, the history walk,
the clear-confirmation state machine, the reasoning resolver and settings controller, and the
quick prompt list, so queueing, failure, retry, reveal, draft restore, reading hold, and the
two-step clear follow the same rules as the terminal window.

The window is opened through `ctx.dialogs.open` and renders `ctx.ui.Dialog` at `x-large`. The
host closes the dialog on Escape or an outside click without a callback, so `ThreadDialog`'s
`onCleanup` reports the draft and reading place through `onClosed`. A dialog token keeps an old
dialog's cleanup from clearing a newer window, and a deleted session marks its token to skip
`remember` because the session state is about to be forgotten. A request in flight keeps
draining while the dialog is down, and an answer raises the dialog only when the reader is in
that session and no dialog is already open.

The GUI context exposes no reactive session message cache, so the model and reasoning state are
read through the session's server client: `session.get` supplies the session model and location, and
`model.list` is read for that location first and falls back to the default catalogue only when
the location lookup rejects or returns no list. `src/gui-model.ts` holds that lookup and the
spoken-message count, which walks every page of `message.list` through its next cursor, counting
only `user` and `assistant` entries with a bounded page size of 1000; an empty session counts
zero. A page without a next cursor ends the walk, while a repeated cursor or any failed page makes
the count unavailable instead of returning a partial total. The tracker keeps the previous count
when a refresh returns no count, ignores a refresh superseded by a newer sequence number, and
publishes only when a session's count changes. The count refreshes when the dialog opens and,
after each side answer, only while that session still has side state. A deleted session removes
its request sequence and cached count so a late refresh cannot write a result back, while other
sessions keep theirs. `src/gui-session.ts` runs the reconnecting `session.deleted` event stream
and the serial model refresh; the entrypoint registers its window/spoken cleanup before the
thread's own deletion handler, preserving the order. `test/gui-model.test.ts` holds the paging,
repeated-cursor, filtering, failure, ordering and deletion rules, and `test/gui-session.test.ts`
holds the model-refresh ordering and delete dispatch. The reasoning RPC contract is unchanged and
is called through `ctx.client.rpc`.

The dialog body uses DOM elements and host `ctx.ui` components rather than terminal renderables:
`ctx.ui.Markdown` renders answers, `ctx.ui.Loader` marks the active question, and host buttons
draw actions and the reasoning cell. `src/gui/field.ts` adapts the DOM textarea to the desktop
controller's field seam and measures its rendered visual rows for the arrow rule above. The
transcript is a scrolling div adapted to the same `Scrollbox` interface `src/reading.ts`
consumes. Its scroll frames are scheduled on demand
instead of running for the widget's lifetime: a frame is requested after a side-state change or
answer-count change, when `ResizeObserver` reports that the transcript or its content resized,
after a scroll-to-end, and again only while an answer is revealing, a hold is active or a saved
reading place is waiting to be restored. When none of those is true the loop stops, because an
idle frame would read the transcript height and write the same scroll position back for nothing.
The frame applies the shared `followDecision` from `src/reading.ts` to a named `FollowFrame`
state of following, growth, hold and restore, and `scrollBoxTo` clamps the target, skips the write
when the rounded position already matches, and suppresses the
manual-scroll handler for programmatic scrolls. Quick prompts open as a floating block over the
transcript; while open, a window capture listener takes Escape, the arrow keys and plain Enter
so the list answers before the dialog or composer does. The listener returns at once for a
composing event before the shared quick-list decision runs or anything is prevented or stopped,
and the composer's key handler and the root `Ctrl+Up`/`Ctrl+Down` handler also return for a
composing event, as under "The quick prompts". Modified Enter — `Shift`, `Ctrl`, `Alt` or `Meta` — passes
through to the focused field and host, so `Shift+Enter` still adds a line and the host shortcuts
keep their meaning; Escape and the arrow keys keep their existing list behavior. Opening the
list through the marker or `Ctrl+Up` returns focus to the composer, and a changed pick keeps its
row visible inside the overflowing list container with minimal scrolling through the
`src/gui/quick-scroll.ts` adapter. The composer is a
textarea with `Enter` to send, `Shift+Enter` for a new line, history recall at the field ends,
and the shared unmodified-`Delete` confirmation when empty. Its `ArrowUp` and `ArrowDown` follow
the visual-line rule under "The questions asked before", using the rendered-row seam from
`src/gui/field.ts` so a softly wrapped draft moves one visual row at a time and only the true
first and last visual rows reach the start, end and recall edges. The `btw` composer pill is the
badge for work that is active, queued, or failed while the window is down. Whole-thread copy
from the footer button and the command palette checks the shared selection guard:
`src/gui/selection.ts` tracks pointer drags beside `window.getSelection()`, so an active drag or
held text leaves the selection to the host. `movedSinceLast` is memoized once per side state and
transcript in the desktop dialog as in the terminal one. The package's `./gui-experimental`
bundle keeps every package external, because the app provides its own Solid, OpenCode and plugin
SDK instances.

The GUI sources live under `src/gui` and are excluded from the root `tsconfig.json`, because
their JSX compiles for Solid's DOM runtime (`solid-js/web`) while the terminal JSX compiles for
`@opentui/solid`. `tsconfig.gui.json` typechecks them with DOM libraries, and the root typecheck
runs both projects. `scripts/build.mjs` emits the GUI bundle as CommonJS with `packages:
"external"` and the DOM Solid transform. `scripts/release-smoke.mjs` checks that the tarball
contains the bundle and evaluates it with host-module stubs to confirm the default export has a
`setup` function; the live desktop dialog is verified by hand, like the terminal window.

## Host compatibility

`scripts/release-smoke.mjs` holds the tested host sets. The minimum set is OpenCode and
`@opencode/plugin` 2.0.19 with OpenTUI 0.5.12 and Solid 1.9.12. The current set is OpenCode and
`@opencode/plugin` 2.4.2 with OpenTUI 0.9.9 and Solid 1.9.20. The package accepts OpenCode 2.x,
OpenTUI `>=0.5.12 <0.10.0`, and Solid `>=1.9.12 <2.0.0`.

The release smoke installs the packed plugin into an empty project with each set, without peer
dependency overrides. It imports every built entry point in a plain Bun process. The upper bounds
keep untested OpenTUI 0.10 and Solid 2 changes out of the declared range. GitHub Actions runs the
same check on Windows and Linux.

OpenTUI 0.9 replaces `renderNode` and `internalBlockMode` with `renderBlock` and parsed
`MarkdownBlock` values. The dialog checks the installed `MarkdownRenderable` prototype, translates
current blocks through `answerToken`, and exposes the same block-state adapter the pointer module
reads. The built package therefore keeps the older renderer path for the minimum host and the
current renderer path for new hosts.

On modern hosts, `MarkdownRenderable.blocks` is an array of `{ kind, renderable }` values in
document order. The array position is the block index used by `renderBlock`, so the adapter filters
its tracked token and renderable pairs by position. Each release-smoke consumer also runs
`test/fixtures/markdown-pointer.ts` with its installed OpenTUI. The probe renders a completed
trimmed answer through `Turn` whose fixed answer carries a paragraph, a setext heading, a task
list with a checked and an unchecked item, and a trailing HTML block, then moves the pointer over
each block and clicks it. Before each block
the pointer is moved away and the rail count is required to return to its baseline, then the
rail is required to add exactly that block's height; each block's assertion therefore cannot pass
on a rail left by the previous block. It requires the exact copied text for all four, which
checks the legacy and modern renderer paths and the task and HTML conversion against their actual
host versions.

## Install notes

The evidence behind the install layout and packaging rules in `README.md`. Every change to the
plugin is published and installed from the private npm registry: pushing `main` runs
`bun run publish:registry` through `.githooks/pre-push` (when the version is already published,
the hook commits `chore: release <version>` and asks for one more push), then run
`opencode plugin update @alexzzzz/opencode-btw-followups-plugin` and `opencode plugin check`.

- An entry counts as a local path when it starts with `file://` or `.`, or when it is
  absolute, which on Windows includes `C:/repos/thing`. Everything else is an npm package
  name.
- `scripts/config-dir.mjs` asks `opencode debug paths config` for the canonical directory.
  The legacy deploy scripts use that answer, so `XDG_CONFIG_HOME` and `OPENCODE_CONFIG_DIR`
  select the same files for the host and the tooling. When the `opencode` executable is missing
  from `PATH`, the fallback takes `OPENCODE_CONFIG_DIR` first, resolved to an absolute path, then
  `XDG_CONFIG_HOME/opencode`, then the home `.config/opencode` directory.
- The loader takes the terminal half from `exports["./tui"]`, and the server half from
  `exports["./server"]` falling back to `main`.
- A plugin installed from npm shows its version in `opencode plugin list` and in the plugins
  dialog; a directory plugin shows as `local`. The host loads the published package from its
  cache. The local deploy scripts (`bun run deploy`, `deploy:check`) remain development tooling
  and tests; copying sources into `<config>/plugins/btw-followups` is not the load path and
  duplicates the package's plugin id.
- The oldest host the README names is OpenCode 2.0.19. Its `@opencode/plugin` 2.0.19 already
  carries the three calls the terminal half makes, `dialog.set` with `size` and `centered`,
  `ui.slot` and `keymap.layer`. The `@opentui/core` 0.5.12 that host ships has the markdown
  renderable with `internalBlockMode`, so the answer keeps its blocks.

## Packaging

`exports` points at `dist/`, built by `scripts/build.mjs`, rather than at the TypeScript
sources the documentation shows. The documented form relies on the host compiling the JSX,
which it only does for a plugin it loads from a directory. Installed from npm there is no
compiler, and the terminal half fails to load with a missing `react/jsx-dev-runtime`.

Before running the publisher, `.githooks/pre-push.mjs` refuses untracked files whose paths match
the package's `files` entries or `package.json`, including ignored files, because `npm pack` would
include them while the pushed commit would not; the error lists every offending path. Entries are
matched as npm `files` entries, including glob patterns and `!` negations applied in order. An
ignored untracked file that is a build entrypoint declared by `main`, `module`, `types`, `bin` or
`exports` is allowed because `npm pack` runs the build and regenerates it. `test/pre-push.test.ts`
runs the hook through a real push into a temporary repository and bare remote, checking refusal
with named paths and no publish step for non-ignored and ignored files under packaged source and
distribution paths, glob matching and negations, allowance for declared generated entrypoints
beside refusal of other ignored files, allowance for a clean committed tree, and allowance for
untracked files outside packaged paths.

`scripts/publish-registry.mjs` publishes to the private registry. It bumps the patch version (or
the requested minor or major version) when the current version is already published, runs
`npm run check`, packs the tarball, uploads the tarball and packument metadata to the registry
host over SSH, and moves both into place. The script runs `main()` only when it is the entry
point, guarded by comparing `fileURLToPath(import.meta.url)` with the resolved `process.argv[1]`,
so `test/publish-registry.test.ts` can import the pure cleanup planner without running a
publish. The planner tracks one progress phase and one paths object instead of loose booleans:
a failure before the packument metadata commits removes the remote temporary metadata path and
removes the temporary tarball path once the upload has been attempted and the final version
tarball once the move has happened, while a failure before any upload attempt or after the
metadata commit removes no tarball. The upload progress is set before the upload starts, because
a failed `scp` can leave its partial temporary file on the server. All remote removals go through
one `rm -f` helper, cleanup errors are ignored so the original publish failure is still reported,
and the package manifest snapshot restore and local temporary directory cleanup stay in place.

`prepack` runs the build for both `npm pack` and `npm publish`. A source checkout with no `dist/`
therefore cannot produce a package without the four entry points: server, terminal, contract,
and the desktop GUI bundle. `prepublishOnly` runs the full release smoke, so a failed package
install, import, or deployment check stops publication.

`bun run release:smoke` starts with `bun run check`. It copies only Git source files to a temporary
directory, verifies that `dist/` is absent, installs the locked development dependencies, and packs
there. It checks the tarball file list, installs the tarball into empty minimum and current host
projects, and imports every public entry point with plain Bun. It also runs each host's
`opencode debug paths config` and exercises `deploy` and `deploy:check` in temporary XDG,
home-default, and host-reported config directories. Every child process must exit successfully.
The workflow in `.github/workflows/release.yml` runs the command on Windows and Linux.

Discovery by filename is a separate mechanism. `<config>/plugins/<dir>/index.ts` and
`tui.tsx` are read directly, so the directory form runs the unbuilt sources and is unaffected
by where `exports` points.

Three Solid compiler settings in the build script are load-bearing. The check for all three
is to import the built output from a plain Bun process and compare the emitted imports with
those of a published OpenCode plugin.

- `generate: "universal"`, because the host is a custom renderer rather than a browser. It
  emits `insertNode`, `spread`, `setProp` and `createElement` instead of the DOM helpers.
- `moduleName: "@opentui/solid"`, so those helpers are asked of the runtime the host
  provides. With the default the output imports them from `solid-js/web` and fails on a
  missing export.
- `delegateEvents: false`, because with delegation on the compiler emits an
  `addEventListener` import from the runtime module, and `@opentui/solid` exports none.

Do not change one without importing the built output from a plain Bun process and checking
that it still loads.

## Verification

The pure modules are covered by tests, and they are the primary seam: the prompt the thread
travels in, Unicode playback and the 90-tick pacing at the 90, 180 and longer boundaries, the
answer-copy guard with HTML fallback and task-list markers, quick-list geometry and scrolling,
the height arithmetic that keeps the panel on the terminal, the store that keeps one thread per
session, the recall walk with the 100-question cap and index rebasing after trims, the
clear-confirmation state machine, the reasoning resolution including Claude 3.7 ids in both naming
orders and Codex fallback, the reasoning settings controller with its retryable initial read, the
desktop model lookup with its located catalogue fallback, the paged whole-session
spoken-message count with repeated-cursor handling and its per-session tracker cleanup, the
desktop session event stream and model-refresh ordering, the shared dialog helper outputs,
question action flows and selection decision, quick-list key decisions including IME composition,
shared clear predicate, unmodified-`Delete` predicate and reading equality, the follow decision and
desktop reading frame, the failed-publish cleanup plan across upload-attempt, moved, committed and
ignored-removal-error cases, the pre-push untracked packaged-file refusal and clean push through a
bare remote, the terminal composer's pass-through of Enter text without clearing
the field, the whole-thread copy text, and the footer's whole-row fitting across narrow
and wide panels including the compact notice, omitted copy label, minimal clear warning and
queue-hint condition. `test/index.test.ts` drives the server entrypoint
with a fake host and holds the reduced server handoff, including a catalogue that exists only at
the session's location, a rejected location catalogue falling back to the default one, a present
location catalogue that lacks the model not falling back, and a rejected initial storage read
leaving the RPC, hook and later writes working with reasoning off. `bun run check` typechecks,
runs the suite and builds the package. The fixed long-thread benchmark is recorded under "The
long-thread benchmark".

The packaging is verified by `bun run release:smoke`. The command packs a clean source archive,
installs the tarball into empty minimum and current host projects, and imports each entrypoint in a
plain Bun process. It also verifies dependency resolution and canonical config deployment against
the real host binaries. `test/package.test.ts` keeps the standalone `npm pack` build gate small, and
`test/deploy.test.ts` holds the host-reported target, XDG behavior, build-backed deployment
freshness and the CLI orphan-bundle check and removal.

The TUI half is verified by hand: rendering, scrolling, the composer, the spinner, the quick list
and its wrap and scroll behavior, a quick question asked by a click, a click on a completed answer
block, a click held off during a reveal, whole-thread copying by keyboard and mouse, a selection
release over `copy thread`, switching sessions with a window up, the line between two exchanges,
the markdown of a finished answer and the same answer after reopening, slow and repeated `Delete`
on a raw terminal and a release-capable terminal, deliberate double-press clearing, and clearing
during an answer reveal. The window pass also opens the window from the command, from the badge
and from `Ctrl+Up`, closes it during an answer and confirms it returns when the answer lands while
the reader stays in that session and stays closed when the reader moved away, toggles reasoning in
the header, and confirms the command palette no longer lists a reasoning action. The manual pass
covers a narrow terminal, a short terminal with a six-row composer and a configuration with the
mouse disabled. On a narrow terminal it also checks a long new-answer notice and the copy label,
each clear-confirmation wording, the footer while the quick prompt list is open over a filled
composer during an active answer, and click copy of a task list and an HTML block in the live
window. The short-terminal pass also checks that resizing below fifteen rows closes an
open window through its normal close path, keeps the draft and thread for reopening from the
badge and `Ctrl+Up` once the terminal grows back, and that focus returns to the composer after
`Esc`, a quick-pick click or `Enter`, the header marker closing the list, `Ctrl+Up`/`Ctrl+Down`,
and typing closing the list. It also covers the five window-side clear-warning disarm triggers:
typing in the composer, picking a quick prompt, submitting a question, retrying a failed question,
and closing the window.

The reading pass also covers two answers revealing back to back where the second starts while
the first is still playing and gets a fresh hold after a hand scroll or a question asked from the
window, and closing and reopening a zero-turn failed thread restores the saved reading place once
the transcript is tall enough.

The desktop GUI half is verified by hand: opening the dialog from `/btw`, the command palette,
the shortcut, and the composer pill; sending a question, queueing a follow-up, and seeing the
reveal and spinner; quick prompts by click and keyboard, where plain Enter asks the pick and
modified Enter passes through to the field and host; copy thread from the footer and command
palette, held off while a text selection is dragged or held, clear confirmation, retry after a
failed answer, the reasoning toggle, draft and reading-place restore, the new-answer notice, and
the dialog closing on Escape while the quick list is open only closing the list. Deleting a
session drops its spoken count without affecting another session's, and a long thread in a long
session is checked by hand for terminal input and render responsiveness. The reading pass checks
a long answer staying at its question after the reveal ends, a short answer still following the
bottom, a hand scroll releasing the hold, and reopening a window with a saved reading place. The
clear pass checks plain `Delete` arming and confirming the warning while `Ctrl`, `Shift`, `Alt`
and `Meta` `Delete` stay with the field, and the quick-prompt pass checks a composing IME's
Enter, Escape and arrows reaching the IME instead of the list. The composer pass checks a long
wrapped draft moving one visual row at a time with `ArrowUp` and `ArrowDown`, with the true first
and last visual rows still reaching the text ends and history recall, and checks that opening
the list from the header marker leaves focus in the composer so the first typed character lands
and closes the list. The quick-prompt pass also checks a short window's overflowing list keeping
the arrow-picked row visible while a tall window does not scroll. An idle open window is checked
for no repeated scroll work.

The failure pass covers `Delete` held off during an answer and over the quick list, the badge for
a paused queue, retry by click and by `Enter`, the preserved error after opening and closing the
window again, and the stored failure and badge for a failure in another session.
