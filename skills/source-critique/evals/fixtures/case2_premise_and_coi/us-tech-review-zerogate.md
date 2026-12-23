# Hands-On Review: ZeroGate Access Plane in a Real Production Team

*Published: June 2026 | Author: Maya Patel, Staff Platform Engineer (independent personal blog; no sponsorship, paid full retail price)*

We migrated our 90-person U.S. SaaS company off an OpenVPN cluster onto ZeroGate Systems' Business plan four months ago. Here is what actually worked and what annoyed us—with zero affiliate links and no vendor pre-review.

## What Worked Well
- **Fast Okta + AWS IAM setup:** Using ZeroGate's native Okta SSO connector and AWS PrivateLink integration, our two-person infra team got staging and prod access wired up in 1.5 days.
- **Noticeably simpler SOC 2 evidence:** Exporting quarterly access logs straight into Vanta saved us about a day of manual screenshot wrangling during our Type II audit.
- **Predictable U.S. SaaS pricing:** At $14/seat/month billed annually in USD, it beat the staff time we were spending babysitting OpenVPN cert rotations.

## Limitations & Rough Edges
- **Control plane lives in US-East:** ZeroGate confirmed all session metadata and audit logs are routed through their `us-east-1` control plane; EU-only or China-mainland data residency is not available on the Business plan.
- **Poor offline / restricted-network tolerance:** The desktop agent requires periodic cloud identity handshakes every 4 hours, which caused headaches when an engineer traveled behind a flaky hotel firewall.
- **Not designed for on-prem legacy apps:** Everything assumes OIDC/SAML-capable identity providers and clean public egress to AWS US regions.

Overall, if you're a U.S.-based cloud-native shop running Okta on AWS, ZeroGate is an easy recommendation for replacing OpenVPN.
