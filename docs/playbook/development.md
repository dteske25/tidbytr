# Development

Initialized projects use a consistent documentation structure.

```text
docs/
├── PROJECT.md
├── ARCHITECTURE.md
├── GLOSSARY.md
├── DESIGN.md
├── OPERATIONS.md
├── capabilities/
│   ├── identity-and-access.md
│   └── inventory-management.md
├── decisions/
│   └── 0001-database-selection.md
├── plans/
│   └── 0001-initial-implementation.md
└── playbook/
```

Create project-specific documents only where relevant.

| Artifact          | Responsibility                                    |
| ----------------- | ------------------------------------------------- |
| `PROJECT.md`      | Product vision, goals, audience, constraints      |
| `ARCHITECTURE.md` | Current system structure and dependency graph     |
| `GLOSSARY.md`     | Authoritative domain terminology                  |
| `DESIGN.md`       | Product-specific visual and interaction standards |
| `OPERATIONS.md`   | Deployment, monitoring, recovery                  |
| Capabilities      | Intended system behavior                          |
| Decisions         | Significant choices and their rationale           |
| Plans             | Approved implementation approach                  |
| GitHub Issues     | Outstanding work                                  |
| Pull requests     | Changes and verification evidence                 |

### Document metadata

Use flat directories with YAML frontmatter for lifecycle and relationships. Keep file paths stable as documents change status.

```yaml
---
id: PLAN-0003
title: Public sharing links
status: active
created: 2026-12-31
capabilities:
  - CAP-003
decisions:
  - ADR-0002
issues:
  - 42
---
```

| Document    | Lifecycle                                                 |
| ----------- | --------------------------------------------------------- |
| Capability  | Proposed, planned, active, retired                        |
| Requirement | Planned, active, retired                                  |
| Decision    | Proposed, accepted, superseded, rejected                  |
| Plan        | Draft, approved, active, completed, superseded, cancelled |

Agents search metadata before reading full documents. Completed plans remain available for historical context.

### Capability-driven specifications

Each capability describes a cohesive area of system behavior.

Include its purpose, actors, requirements, business rules, acceptance criteria, failure cases, permissions, and related decisions.

Use permanent identifiers for capabilities, requirements, and acceptance criteria.

```text
CAP-003     Inventory sharing
SHARE-04    Configure sharing link expiration
SHARE-04.1  Expired links deny access
```

Record approved requirements immediately as planned. Promote them to active after implementation and verification. Preserve retired identifiers without reuse.

Agents maintain these documents throughout the project lifetime and update them in the same PR as intentional behavior changes.

### Conflict detection and alignment review

Every implementation plan must examine affected capabilities, accepted decisions, existing implementation, and relevant tests.

Explicitly identify:

- Requirements introduced, changed, or retired.
- Existing decisions affected or superseded.
- Contradictions with previous direction.
- Security, operational, and compatibility consequences.
- Recommended resolution and required test changes.

Plan approval covers explicitly disclosed reversals. Newly discovered consequential conflicts require clarification before the affected work continues.

Never silently rewrite approved requirements to accommodate implementation defects.

### Decision authority

| Action                                             | Authority               |
| -------------------------------------------------- | ----------------------- |
| Investigation and technical research               | Autonomous              |
| Implementing approved behavior                     | Autonomous              |
| Routine dependencies and internal refactoring      | Autonomous              |
| Maintaining documentation and automated tests      | Autonomous              |
| Resolving CI failures                              | Autonomous              |
| Committing, pushing, opening PRs                   | Autonomous              |
| Verifying deployed previews                        | Autonomous              |
| Changing approved product behavior                 | Resolve during planning |
| Significant architecture or infrastructure changes | Resolve during planning |
| Recurring costs and destructive operations         | Explicit authorization  |
| Production access, DNS, or manual data changes     | Explicit authorization  |
| Merging PRs                                        | Daric                   |

After approval, agents should work independently through completion. Interruptions are reserved for consequential decisions, genuine blockers, or newly discovered risks.

### Complete vertical feature delivery

The unit of delivery is a complete, independently reviewable feature.

A feature PR includes all applicable:

- Database migrations and persistence.
- Business rules and authorization.
- API contracts and implementation.
- Frontend workflows.
- Automated tests.
- Capability and operational documentation.
- Deployment preview and verification evidence.

Agents may use incremental commits internally. Avoid splitting work by technical layer or arbitrary PR size limits.

Decompose features into separate PRs only when each delivers independently useful functionality. Disclose proposed decomposition during planning.

### Git and parallel agent workflows

- Maintain a clean, current `main` checkout.
- Use a dedicated Git worktree and branch for each independent PR.
- Isolate local development ports, databases, and temporary resources.
- Use `feat/`, `fix/`, `refactor/`, `docs/`, and `chore/` branch prefixes.
- Use concise, imperative commit messages.
- Preserve unrelated developer and agent changes.
- Reconcile with current `main` before final verification.
- Prefer squash merging and safe cleanup of merged worktrees and branches.
- Preserve concise handoff information for interrupted work.

Search with `git grep -nE '^(id|status|capabilities|decisions|issues):|CAP-|ADR-' -- docs`. Inspect related code and tests. Draft a [plan](../templates/plan.md) and request approval of the complete scope. Use the [project](../templates/project.md), [architecture](../templates/architecture.md), [capability](../templates/capability.md) and [decision](../templates/decision.md) forms. Assign the next free ID before committing. Use lowercase metadata, numbered filenames and inline requirement statuses as shown in [the example](../templates/capability.md). Move forward through listed stages. Superseded records name a same-kind successor in superseded_by. Rejected decisions and cancelled plans are terminal alternatives.

For defects, record expected and observed behavior, reproduce with a failing regression, isolate the cause, fix and rerun the regression and adjacent cases. Escalate ambiguity about intended behavior. For interruptions leave branch, commit, completed checks, open risks and next action in the plan. Finish with [review](review.md).
