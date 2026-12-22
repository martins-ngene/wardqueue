# Wardqueue: Design

An approver should be able to answer three questions at a glance: **what** will happen, **why** is it risky, and **who** asked.

## Principles

- Risk always has a text label as well as a color.
- The exact action is shown before anyone approves it.
- Every point in the score has a reason next to it.
- Empty screens explain what to do next.
- A blocked request explains which rule blocked it.

## Styles

The styles are in `static/shared/style.css`, shared by all screens.

| Use | Light | Dark |
|---|---|---|
| Background | `#f6f8f4` | Dark navy |
| Panel | White | `#141b24` |
| Text | `#10161e` | `#f6f8fa` |
| Quiet text | `#475566` | `#a9b5c5` |
| Lines | `#ccd5c9` | `#2a3441` |
| Accent | `#406100` | `#d3fa75` |
| Problem | `#97391a` | `#ffb69f` |

IDs, fingerprints and connection settings use IBM Plex Mono. The layout adapts to narrower screens at 1080, 850 and 680 px, and keyboard focus is visible.

## Shared states

| State | What the user sees |
|---|---|
| Loading | A loading message |
| Empty | A short message |
| Error | What went wrong |
| Already decided or expired | The final status, with no approve or deny buttons |
| Not allowed to decide | The reason |
