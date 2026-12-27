# ADR 0010 — Heliostat states

**Status:** proposed (2026-12)

## Context
To simulate a field with some heliostats off, the user has to edit the pivot
of each by hand, and to remember what was there. Solstice has no "disabled"
field, but its format can write every case
([#92](https://github.com/eguillot/solstice-gui/issues/92)). What "off" means
depends on the plant:

| | Solar furnace (Odeillo) | Tower |
|---|---|---|
| **Standby**: follows the sun, aims elsewhere | about 7° below the axis, to aim under the concentrator | another point, e.g. 50 m east of the receiver |
| **Stow**: at rest | vertical, facing south | flat, facing the sky or the ground |
| **Missing**: not there | | |

The original text has to come back byte for byte (ADR 0002), also after the
file was saved and opened again.

## Decision
- **A heliostat is one use of an entity with a `zx_pivot`.** It is named after
  the outermost entity that holds this pivot, no other pivot, and not the
  anchor it aims at: `heliostat_18`, not `heliostat_18.pivot`. An `x_pivot`
  (trough, linear Fresnel) is not one.
- **Each state is ordinary Solstice text:**

  | State | Change |
  |---|---|
  | Standby at a point | the pivot's `target` becomes a `position` |
  | Standby with an offset | the `direction` of the `target` is turned by the angle |
  | Stow | the `zx_pivot` becomes a fixed `transform`, computed so that the pivot's local +Y, the normal Solstice aims, takes the chosen direction in the world; `spacing` and a `transform` already there are included |
  | Missing | the entity is commented out |

  An offset only applies to a `direction`: with an anchor or a position, each
  heliostat has its own direction, and standby takes a point.
- **The user gives the values**, once for the group: the point or the angle, and
  the direction of the stow. The app proposes, and never guesses the plant.
- **The original stays in the file, in comments**, around the lines that change:

  ```yaml
  # solstice-gui: stow, up. Original:
  #|      zx_pivot: *aim
        transform: {rotation: [90, 0, 0]}
  # solstice-gui: end
  ```

  A block covers the whole lines of the smallest key or list item in block
  style that holds the change. Turning on again removes the block and the `#|`.
  The first line says the state and its values, so an opened file shows them.
- **Shared text is copied, never changed.** When the pivot is in a template
  that other heliostats use, the template is copied after itself, in a block
  with nothing under _Original_, and the heliostats turned off use the copy.
  There is one copy per state and values. It goes with its last user.
- **`primary` does not change.** Solstice traces the heliostats off and finds
  by itself that they miss the receiver. They still count in the power the
  field could collect, so the efficiency is that of the whole field.
  `primary: 0` cannot be the rule: with it on every heliostat, Solstice stops
  ("Error in integrating the solar flux").
- **A group changes in one undo step**, as text patches like any other edit.

## Refused, with the reason shown
- Removing an entity whose YAML anchor is used elsewhere, or that holds the
  anchor another pivot aims at.
- Turning on a heliostat whose lines were edited inside a block: the app would
  write other lines from the original. It shows them, and asks before dropping
  the edit. What is outside the block, e.g. its position, is kept in any case.
- A heliostat with no line of its own, e.g. two on one line: the app says to
  put them on separate lines.

## Consequences
- The file runs in Solstice as it is, and stays readable without the app.
- A tool that rewrites the YAML without its comments loses the way back; the
  heliostats then stay in their state, as ordinary text.
- Duplicating or deleting an entity has to take its blocks along.
- A missing heliostat is not in the model: the list reads it from its block.
- Turning off a whole field writes a block per heliostat. For very large
  fields (step 6 of #92), one block on a shared pivot could do.

## Alternatives
- **Keep the original outside the file** (browser, second file): lost when the
  file is sent to someone or opened elsewhere.
- **Keep the whole item in comments**: simpler, but the file doubles, and what
  was edited meanwhile, such as a focal length, would be lost.
- **`primary: 0`**: see above. No ray would start from these mirrors either, so
  what they heat in standby would not show.

## Checked
Three files, each with two or three of the states, with LF and CRLF line ends: Odeillo (shared
template, one line per heliostat), Thémis (pivot by alias) and a field as
solsticepy writes it (one template per heliostat). Solstice runs them, with one
heliostat less in the two that have a missing one; the app opens them with
nothing to report; the original comes back byte for byte. With every heliostat
in the state, nothing measurable reaches the focus (figures in #92).
