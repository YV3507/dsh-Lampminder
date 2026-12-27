# Contributing

Thanks for helping Lampminder (星火计划). The plugin is a read-only DSH tool for finding low-visibility, maintained GitHub projects with an open issue worth helping with.

## Ways to contribute

- Report reproducible bugs or confusing behavior.
- Improve documentation, fixtures, or test coverage.
- Suggest discovery or scoring changes with concrete examples.
- Improve compatibility with supported DSH releases.

Please keep changes inside the plugin's read-only scope: no repository cloning, code execution, comments, pull requests, or automatic contact with maintainers.

## Development setup

Requirements:

- Node.js 22.12 or newer;
- pnpm;
- DSH `0.4.0-alpha.1` or a later 0.4 release for manual plugin checks.

```powershell
pnpm install --ignore-scripts
pnpm run check
pnpm test
```

Tests replace the GitHub client with deterministic fixtures and do not need network access or a real token. The optional manual DSH check uses the plugin page and the `worthy_projects` tool; report the DSH version you tested.

Node.js 22 and 24 both run the repository test command `node --test`. In a restricted DSH Windows sandbox, the test runner may be unable to spawn its default worker processes; run the tests in a regular terminal or use Node.js 24 with `node --test --test-isolation=none` for a local workaround. The isolation flag is not available on Node.js 22 and is not part of the repository scripts.

## Design boundaries

- The GitHub client only talks to `https://api.github.com` and keeps TLS verification enabled.
- Tokens stay in DSH credentials or the launch environment; never put them in plugin configuration, fixtures, logs, or tests.
- `find` is incremental and bounded by `scanBudget`; do not add an unbounded background scan.
- Settings are live editable fields backed by the Host `Config` schema and DSH `configForms`. Do not write the profile patch directly.
- `engines.dsh` is currently `^0.4.0-alpha.1`. Changing it requires checking the plugin surfaces against the relevant official release and upgrade notes, and ideally running a smoke test on the oldest supported version.
- The repository may add tests or internal helpers, but public tool actions and candidate IDs should remain compatible.

## Pull requests

Use the pull request template and include:

- the behavior changed and why;
- tests run and their results;
- any manual DSH check with the DSH version;
- documentation or changelog updates when user-visible behavior changes.

Keep each pull request focused. Avoid mixing dependency updates, a feature, and formatting changes in one change unless they are necessary together.

## License

By contributing, you agree that your contributions are licensed under the MIT License in [LICENSE](LICENSE).
