# Evals: experimental-architecture-stress-test

## Should trigger

- "I'm picking up issue #412, it's a meaty new feature. Before I build, I want to make sure
  the architecture is right." -> routes to experimental-architecture-stress-test
- "We have a draft design for the sync engine. Pressure-test it across the failure flows and
  tell me if it's the right architecture before we commit." -> routes to
  experimental-architecture-stress-test
- "Last feature we shipped the wrong architecture and found out through a pile of review
  bugs. Run the design through its worst cases first this time." -> routes to
  experimental-architecture-stress-test
- "Review this proposed architecture from the user, developer, security, and cost angles
  before we write code." -> routes to experimental-architecture-stress-test
- "Stress-test the green/yellow/red flows of this design and give me a keep-or-redesign
  verdict." -> routes to experimental-architecture-stress-test

## Should NOT trigger

- "Design this before implementation — give me the public API, call graph, and test
  adapters." -> experimental-architecture-spec (drafting, not validating)
- "Review this PR for bugs and regressions." -> default code review behavior
- "What tests should we add for this risky change?" -> test-strategy
- "Fix this one-line null check bug." -> no skill, implement directly
- "Help me understand how session persistence works in this repo." -> learn-by-tracing
- "Is this change placed in the right layer?" -> system-design-review (single placement
  check, not a full pre-implementation validation loop)
- "Create a new skill for onboarding contributors." -> meta-authoring

## Verification

- Composes (does not re-derive) a Phase 1 draft; skips drafting when handed a draftPath.
- Enumerates flows tagged green/yellow/red and stresses each against the draft, reporting
  unmodeled assumptions as findings.
- Reviews from the standing reviewer personas in `personas/` (shipped with the skill), each in
  a separate context from the drafter. The standing panel is four lenses (end-user, developer-experience,
  architect, security); the cost lens is conditional (deep tier / `args.lenses`), and its one
  structural check — model-routing fit — is folded into the architect lens.
- Clusters findings by root cause and renders a KEEP / REVISE / REDESIGN verdict.
- Offers the Workflow run as opt-in (never launches the fan-out silently) and degrades to an
  inline four-phase run when declined.
- Stresses the original design intent, not a supplied bug list.
- `args.rigor` (alias `args.cost`, values `quick|standard|deep` or `low|medium|high`) tunes the
  workflow's own cost/rigor. `standard` (default) reproduces the historical routing exactly.
  `quick` collapses every step to Sonnet, stresses red-only, runs three lenses. `deep` adds a
  completeness-critic enumeration round, multi-vote refutation of unmodeled red findings, and
  the cost lens. `args.lenses` overrides the panel's reviewer set for one run.
- A scoped tier (or `args.bands`/`args.lenses`) never yields a full-coverage KEEP: the verdict
  is told which bands and lenses were out of scope, and the code-level coverage check still
  blocks a KEEP that coexists with an unmodeled red flow, an unevaluated flow, or a failed
  (vs. scoped-out) lens.
- The cost lens is not a standing panel member: model-routing fit lives in the architect lens,
  and the deeper token/spend profile runs only at `deep` or via `args.lenses`. Neither reviews
  the cost of running the stress-test itself — that is the `args.rigor` dial, not a perspective.

## Noisy real-world

- "Okay we're about to start the file-upload-v2 work. I do NOT want a repeat of last time
  where the design looked fine and then review turned up a dozen race conditions and we had
  to rewrite it. Before anyone writes code: take the design, throw the nasty cases at it —
  user cancels mid-upload, two uploads at once, a giant binary — and from the user/dev/
  security/cost angles tell me whether the architecture actually holds or needs rethinking."
  -> routes to experimental-architecture-stress-test
