# Changelog

All notable changes to Lampminder are documented here.

## [0.1.1] - 2026-12-27

Initial public release.

### Added

- Read-only `worthy_projects` tool with `find` and `inspect` actions.
- Explainable discovery gates and scoring for low-visibility, maintained GitHub projects.
- Optional language, repository-topic, issue-label, star, age, and activity filters.
- Persistent scan cursors, candidate history, pending repositories, and TTL/ETag response cache.
- Lampminder / 星火计划 settings card in the DSH Plugins page with live configuration updates.
- Bilingual Chinese and English UI metadata.
- MIT license, CI for Node.js 22/24 on Linux and Windows, repository templates, and dependency update configuration.

### Changed

- DSH compatibility range is `^0.4.0-alpha.1`.
- Test command uses Node's standard `node --test` for Node.js 22 compatibility.
