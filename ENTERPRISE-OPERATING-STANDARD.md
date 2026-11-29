# Sørgulen enterprise operating standard — test development only
- Accepted V4 office design remains default. Compact light workspace, dark navigation, prioritization by action. Field and winter retain large touch targets and offline behavior.
- Stable case root and work-order identity are distinct; never join by customer name, amount or date. Preserve IDs and references. Never reuse cancelled case numbers. Shared invoices must never be counted in full against each case.
- Fiken is authoritative for bookkeeping. Distinguish invoice issue, payment, recorded work, costs and booked revenue. No profit from incompatible tax bases or incomplete cost categories. Missing remains unknown.
- Existing server-authoritative entry IDs, immutable issued snapshots, idempotency, rounding, partial billing and financial locks remain binding. Read models do not replace them. Preserve customer portal, shift approval and snow workflows.
- Before change: read dependencies, document invariants, backup branch. Staging only unless explicit production authorization. Test negative/failure and regression cases. Verify exact commit, deployment and authenticated phone/PC behavior. Roll back regressions. Missing evidence is not a pass.
- No real data, messages or accounting side effects in staging. Persistent isolated test database and backup required before backend migration. Free Render sandbox is volatile.
## V5
Case-linked read-only project summaries and grouped controls. Shared invoice sums excluded and cost categories separate. No budget editor, permanent numbering, machine register, accounting reconciliation or multi-user authorization released.
## Next
Durable isolated DB; authoritative registry and migrations; event/outbox and audit; purchasing and financial read model; milestones and budgets; assets/resources; controlled automation; roles/organization.