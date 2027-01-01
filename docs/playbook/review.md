# Review

Require self-review on every PR.

Require an independent agent review with fresh context for high-risk changes involving authorization, migrations, sensitive data, architectural boundaries, and consequential integrations.

Reviewers evaluate the approved plan, affected capabilities, architectural decisions, actual changes, and verification evidence.

### Mandatory deployed preview verification

The implementing agent must exercise the deployed software after CI completes.

Verify the latest commit, primary journeys, relevant permission and failure paths, responsive layouts, keyboard interaction, and visible usability. Use actual browser interaction for user-facing features.

Fix failures and repeat verification. Report blocked checks accurately.

### Definition of done

- [ ] Complete intended feature delivered.
- [ ] Capabilities and architectural decisions updated.
- [ ] Active behavioral requirements covered by passing tests.
- [ ] Architecture validation passes.
- [ ] Formatting, linting, type checking, tests, and builds pass.
- [ ] Applicable migrations verified.
- [ ] CI passes on the latest commit.
- [ ] Deployed preview or local-only installed artifact exercised successfully.
- [ ] Relevant design and accessibility requirements verified.
- [ ] Self-review completed.
- [ ] Independent review completed when required.
- [ ] PR includes scope, verification evidence, preview URL where applicable, and outstanding risks.

Daric retains merge authority.

Compare the diff to the merge base. Trace authorization and data flow, inspect generated SQL and prove regressions with tests. For high risk, supply an independent reviewer the plan, branch and evidence without prior conclusions. Resolve findings and repeat affected checks. Record commit, environment, browser, steps, expected and observed results on the PR. For APIs exercise deployed HTTP endpoints. For local tools substitute evidence from an isolated installed artifact for deployment and URL checks.
