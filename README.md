# Yak Labs public skills

These are the agent skills we use internally at Yak Labs to build our own products —
extracted from our tooling, generalized to be repo-agnostic, and shared here. A skill is a
reusable, model-invoked capability: a routing-first `SKILL.md` that an agent reaches for when a
task matches, without you having to spell out the procedure each time. The format is a plain
directory of Markdown and supporting files — not tied to any one agent product.

We build these for ourselves first and open them up because they're useful beyond our own
repos. Each is a self-contained directory under [`skills/`](skills/): a `SKILL.md`, plus any
`references/`, `assets/`, `personas/`, and `agents/` it needs.

## Skills

| Skill | What it does |
| --- | --- |
| [`experimental-architecture-stress-test`](skills/experimental-architecture-stress-test/) | Validate a feature's architecture *before* implementation: draft it concretely, adversarially stress it across green/yellow/red flows, challenge its assumptions against prior art, review it from five reviewer perspectives (end-user, developer-experience, architect, security, cost), and render a keep/revise/redesign verdict that clusters findings by root cause. Ships the five reviewer personas and a multi-agent orchestration script. |
| [`company-money-dashboard`](skills/company-money-dashboard/) | Build a private, self-refreshing dashboard of a company's money in and money out from its bank, corporate cards, billing (e.g. Stripe) and accounting tools: cash, spend by category, revenue, burn and an editable runway projection. Keeps transfers, card bill payments and investor money out of spend, reconciles every account against its reported balance, asks only about the vendors it cannot place, and keeps a short cash/burn/runway snapshot in agent memory so later sessions start from current numbers. Ships a stdlib `build.py`, a CSV importer and invented sample data (`python3 scripts/build.py assets/sample`). |

## Using a skill

Each skill is a directory of Markdown plus supporting files. To use one, copy (or symlink) its
directory into wherever your agent harness discovers skills, keeping the internal structure
intact. The `SKILL.md` frontmatter `description` is what drives when the skill is invoked, so
preserve it.

## Harness requirements

These skills are written against a capable agentic harness and assume some capabilities beyond
plain text generation. Read a skill's `SKILL.md` for its specifics; common assumptions:

- **File and shell access** — reading the repo, running commands, writing artifacts.
- **Multi-agent orchestration** — some skills (e.g. `experimental-architecture-stress-test`)
  fan out dozens of sub-agents and coordinate their results. On a harness without an
  orchestration primitive, run the skill's documented single-agent inline fallback instead.
- **Model routing** — where a skill pins steps to cheaper vs. stronger models for cost, map
  those to the equivalent tiers your harness offers (or ignore the routing and run one model).

They were built and exercised with [Claude Code](https://docs.claude.com/en/docs/claude-code),
but nothing in the skill format is specific to it — the tool and model names in a script are
the adaptation surface for another harness.

## Layout

```
skills/
  <skill-name>/
    SKILL.md            # frontmatter (name, description) + the routing-first body
    references/         # deeper design notes, evals, loaded on demand
    assets/             # templates and scaffolding the skill fills in
    personas/           # reviewer/agent personas the skill reads at runtime
    agents/             # optional per-harness interface metadata
    scripts/            # orchestration or automation scripts the skill runs
```

## License

[MIT](LICENSE) © Yak Labs.
