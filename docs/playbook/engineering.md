# Engineering

Apply DRY, SOLID, KISS, and YAGNI pragmatically.

Favor high cohesion, low coupling, explicit interfaces, strong typing, local reasoning, and straightforward implementations. Avoid premature abstractions and duplicated knowledge that requires manual synchronization.

Keep policy in pure functions. Validate unknown input at boundaries, narrow types before use and handle expected failures explicitly. Inject time and external services where tests need control. Extract a shared rule when callers must change together. Leave unrelated similarities independent. Keep diffs focused and explain non-obvious constraints in comments.
