# Changelog

All notable changes to this project are documented in this file.

## [1.0.2] - 2026-12-27

### Fixed

- npm now selects the root English `README.md` for the package page. The
  Russian documentation moved to `docs/README.ru.md` so npm's root README
  detection cannot pick the localized file instead.

## [1.0.1] - 2026-12-27

### Documentation

- Expanded the English README with a plain-language overview, an at-a-glance
  table, installation steps, FAQ and search keywords.
- Added more npm discovery keywords to the package manifest.

## [1.0.0] - 2026-12-27

### Added

- Initial public release.
- Neutral composer indicator in the same visual style as DSH's built-in
  activity and usage readouts.
- Native-looking limits panel with 5-hour, weekly and monthly usage,
  remaining share, progress bar, reset countdown and exact reset time.
- Authenticated Host route that resolves the OpenCode API key from the DSH
  credential store and keeps it out of the browser.
- Automatic refresh once a minute while visible, manual refresh, loading,
  stale-data and classified error states.
- Russian and English interface, light and dark DSH themes, keyboard focus
  handling and accessible labels.
