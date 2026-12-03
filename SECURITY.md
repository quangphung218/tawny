# Security policy

Tawny handles meeting audio, transcripts and API keys on people's own computers, so security reports are welcome and taken seriously.

## Reporting a vulnerability

**Please do not open a public issue, discussion or pull request for a security problem.**

Report it privately through GitHub Security Advisories:

1. Go to <https://github.com/quangphung218/hootnote/security/advisories/new> (repository **Security** tab › **Report a vulnerability**).
2. Describe the problem, the affected version or commit, steps to reproduce, and what an attacker could do.
3. Do not include real meeting recordings, transcripts or working API keys. Use test data.

You should get a first reply within 7 days. We will keep you updated while we confirm and fix the problem, agree on a disclosure date with you, and credit you in the advisory and the changelog unless you prefer otherwise.

## Supported versions

Tawny is in beta. Only the latest release and `main` receive security fixes.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | No |

## Scope

In scope, for example:

- Anything that lets another program, web page or user on the machine read recordings, transcripts, notes or API keys, or start recording.
- Ways to run code inside the app (renderer escapes, IPC handlers that trust the wrong sender, Electron fuse or launch-guard bypasses).
- The local `whisper-server` endpoint being reachable or usable by web pages.
- Keys or meeting content sent to a cloud provider while **Local only** is on, or to any party other than the chosen provider.

Out of scope:

- Problems that need an attacker who already has full control of the user's account or machine.
- The builds being unsigned or not notarised (a known limitation of the beta).
- Vulnerabilities in third-party components with no impact on Tawny: please report those upstream.
