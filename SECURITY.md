# Security policy

## Supported versions

Security fixes are provided for the latest published version of Lampminder and the current `main` branch.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability.

Use GitHub's [private vulnerability reporting](https://github.com/YV3507/dsh-Lampminder/security/advisories/new). If that option is not available, open a minimal public issue asking for a private contact path without including exploit details, secrets, or private repository data.

Please include:

- affected version or commit;
- DSH and Node.js versions;
- reproduction steps and impact;
- any suggested mitigation.

Reports are handled on a best-effort basis. Do not include GitHub tokens, credential files, or other secrets in a report.

## Scope

In scope:

- token handling or leakage through logs, responses, cache files, or the settings page;
- HTTPS endpoint restrictions and hostname/certificate validation;
- plugin-page code execution or cross-site scripting;
- unsafe handling of GitHub content or prompt injection that could cross a trust boundary;
- dependency or packaging issues.

Lampminder is a read-only discovery tool. It does not clone repositories, execute repository code, post comments, or open pull requests. Vulnerabilities that require the user to run arbitrary code outside the plugin are generally out of scope.
