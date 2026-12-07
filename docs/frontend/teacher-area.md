# Teacher area

The teacher workspace (`/professor/**`, plus `/avaliacoes` and lesson dialogs for the TEACHER
role) has its own palette and composition. It is used mostly on a phone, standing in a classroom,
with one thumb. Every decision below serves that scene first and the desktop second.

Status: proposal implemented for review on `feat/professor-redesign`. The owner has not yet
accepted the direction; treat it as a workshop result until recorded otherwise.

## Idea: the class register ("caderneta")

The teacher's own artefact is the paper class register. Light mode reads as that register: paper
surfaces on a chalk-grey canvas, blackboard-green ink for actions and selection, a red correction
pen for absences and a highlighter yellow for what needs attention. Dark mode is the blackboard.

## Palette

`AreaAttribute` sets `data-area="teacher"` on `<html>` for the TEACHER role. The overrides live in
`packages/ui/src/styles/tokens/area-teacher.css` and redefine semantic roles only, so shared
components follow without branching and portaled dialogs inherit them.

| Role                                    | Use in the teacher area                                       |
| --------------------------------------- | ------------------------------------------------------------- |
| `background` / `card`                   | Chalk canvas and paper surfaces; separate them by tone only   |
| `primary`                               | Blackboard green (light) or jade chalk (dark): the one action |
| `mark-present` / `mark-present-surface` | Attendance "presente" and good indicators                     |
| `mark-absent` / `mark-absent-surface`   | Attendance "falta" and indicators under the threshold         |
| `highlight` / `highlight-foreground`    | Highlighter: the active tab and what needs attention now      |
| `surface-raised`                        | Sticky bars and sheets that float above paper                 |

Outside the area the `mark-*`, `highlight` and `surface-raised` roles fall back to the shared
status roles, so a teacher component rendered elsewhere stays legible.

## Type

Body text uses the system grotesk stack in the teacher area. Page titles keep the display serif,
like a printed register heading. Numbers use tabular figures. Three sizes do most of the work:
page title (26px phone, 32px desktop), body (15–16px) and caption (13px).

## Composition rules

- Phone first. Tap targets are at least 44px; attendance marks are at least 48px.
- One primary action per screen. On long phone screens it sits in a sticky bottom bar
  (`surface-raised`) above the tab bar, never below a long list.
- Paper panels (`Panel`) sit on the canvas without frames or shadows. Rows inside lists keep
  `border-subtle` separators because they are operational data.
- Metrics (`Metric`, `MetricGrid`, `RatioBar`) show the figure large and the label small, in
  sentence case. `ratioTone` gives the shared thresholds: 85% and above is present-green, under
  75% is pen-red, between is warning.
- No gradients, glass, glows, uppercase tracked labels or decorative icons on cards.
- Motion is short (120–280ms, `--lz-ease-standard`), on transform and opacity, and always has a
  `prefers-reduced-motion` fallback.

## Building blocks

`apps/web/src/features/teacher-workspace/kit/kit.tsx` holds `Panel`, `MetricGrid`, `Metric`,
`RatioBar` and `ratioTone`. `shared.tsx` holds `TeacherPage`, `TeacherLinkRow` and
`TeacherQueryState`. Prefer them over new local surfaces.

## Navigation

Phones get a bottom tab bar with Início, Agenda, Turmas, Notas and Ocorrências. The desktop
sidebar adds Alunos and Indicadores. The active tab carries the highlighter behind its icon.
