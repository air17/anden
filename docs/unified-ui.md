# Unified public shell and admin layout

Research decisions:
- [Carbon contained lists](https://www.carbondesignsystem.com/building-blocks/core/components/contained-list/guidelines): group related admin actions and statuses; keep explicit action labels.
- [Carbon forms](https://www.carbondesignsystem.com/building-blocks/core/components/form/guidelines): use explicit labels and short inline help; retain explicit Save/Delete for credentials.
- [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow) and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum): all preference controls have 44 CSS px hit areas; one column on narrow displays, two on wide displays.

Public boards keep their existing routes, deep links, data lifecycles and history. Native same-origin View Transitions keep shared header, tabs and selected indicator visually anchored; users who request reduced motion or older browsers receive ordinary navigation. They do not redirect, embed iframes or fetch bus data on rail boards.

The bus notification drawer manages the exact same Metro/Cercanías watches and push device as rail. No bus stop/line subscriptions or unsupported bus incident pushes are introduced. The iOS push activation guide is reused on all three sections.
