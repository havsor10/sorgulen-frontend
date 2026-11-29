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

## Owner-operated field standard (2026-11-29)
One owner performs both administration and physical work. Prioritize a large total timer, color-coded start/pause/stop and direct two-column registration buttons on the active job. Use exact selected job ID, never silently substitute another job. Completion uses existing server checks. Voice dictation uses the device keyboard, not an audio recording service. Customer portal images are explicitly identified; existing visibility and publish checks remain. No duplicate registration systems. Target 1–3 interactions for frequent actions where practical, preserve offline queues and explicit confirmations for financial or customer-visible changes.

## Approved field reference is binding
Reproduce the approved visual reference, including title hierarchy, exact visible action labels, two-column tile count/order, colors and relative proportions. Extra features belong outside the card in a collapsed section. Do not add them to the approved panel without explicit approval. Talemelding means device dictation in this implementation, and completion opens the established guarded workflow; do not claim audio recording or automatic completion. Validate actual visual output before claiming parity.