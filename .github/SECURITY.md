# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.x     | Yes       |

## Reporting a Vulnerability

If you discover a security vulnerability in `veract` (for example, an XSS bypass in `veract/ssr`'s `escapeHtml`, a contract bypass in `createStore`, or a prototype pollution issue in DOM prop binding):

1. **Please do not open a public GitHub issue** for undisclosed security bugs.
2. Use GitHub's **Private Vulnerability Reporting** ("Security" tab -> "Report a vulnerability") on `Rahulchaube1/veract`.
3. Include a minimal reproduction (a failing `verifyStore()` counterexample trace or small test case is ideal).

We aim to acknowledge reports within 48 hours and ship a verified fix promptly.
