# Security policy

Security fixes target the latest `0.1.x` release and `main`.

Report vulnerabilities through **Security → Advisories → Report a vulnerability** in the GitHub repository. If the button is unavailable, contact the maintainer through the private channel already used for the project and ask for a secure way to share details. Include the affected version, potential impact, minimum reproduction steps with synthetic data, and any known mitigation. Keep credentials, customer data, and exploit details out of public issues and logs.

Operators should rotate exposed credentials, review access logs, and invalidate affected sessions. Coordinate any public disclosure with the maintainer once an advisory and a fix are available.

The [deployment guide](docs/DEPLOYMENT.md) describes production role separation and secret handling. The [readiness report](docs/PRODUCTION_READINESS.md) records the tests and remaining operational risks.
