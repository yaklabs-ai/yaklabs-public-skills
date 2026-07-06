export const meta = {
  name: "architecture-stress-test",
  description:
    "Validate a feature architecture before coding: draft it concretely, adversarially stress green/yellow/red flows, review from reviewer personas, and render a root-cause-clustered keep/revise/redesign verdict.",
  phases: [
    {
      title: "Draft",
      detail: "concrete architecture (composes experimental-architecture-spec)",
    },
    {
      title: "Challenge",
      detail:
        "trace assumptions to requirements; distill problem shapes; map to existing patterns/tech",
    },
    {
      title: "Stress",
      detail: "enumerate + adversarially stress green/yellow/red flows",
    },
    {
      title: "Verify",
      detail:
        "deep tier only: refute unmodeled red findings before they drive a verdict",
    },
    {
      title: "Panel",
      detail: "reviewer personas review the draft + stress findings",
    },
    {
      title: "Verdict",
      detail: "cluster findings by root cause; keep / revise / redesign",
    },
  ],
};

// ---- cost/rigor tier ------------------------------------------------------
// ONE dial that moves the workflow's OWN cost and rigor together — distinct
// from the cost-economics-reviewer persona, which reviews the cost of the
// ARCHITECTURE under test. This governs what WE spend running the stress-test.
//
// The two failure modes it guards against are symmetric: a top-tier session
// silently paying top-tier for 50 stress agents (over-spend), and a
// high-stakes design getting only a one-vote, red-band, cheap-model pass
// (under-rigor). The caller picks the point on that axis; the table below is
// the only place model/breadth/depth knobs live.
//
// Each tier sets:
//   models    — per-step model; `null` inherits the session model (judgment steps).
//   effort     — reasoning effort for the two judgment steps.
//   personas   — which review lenses run (subset of the five).
//   defaultBands — bands stressed when the caller does not pass args.bands.
//   completenessCritic — deep only: a second enumeration pass that hunts for the
//                        CLASS of flow the first pass silently assumed away.
//   verifyRedVotes — deep only: independent refuters per unmodeled RED finding, so a
//                    REDESIGN rests on confirmed structural gaps, not one agent's misread.
//
// standard === the historical routing: the volume cost center (per-flow stress,
// often 30-60 agents) is Sonnet; enumeration + panel are Opus; only the
// judgment-critical steps (draft-from-scratch, challenge, verdict clustering)
// inherit the session model. quick collapses everything to Sonnet for a cheap
// sanity pass; deep spends up for a structurally more thorough test.
const TIERS = {
  quick: {
    models: {
      loadDraft: "sonnet",
      draft: "sonnet",
      enumerate: "sonnet",
      stress: "sonnet",
      challenge: "sonnet",
      panel: "sonnet",
      verdict: "sonnet",
    },
    effort: { challenge: "medium", verdict: "medium" },
    personas: ["architect", "security", "developer-experience"],
    defaultBands: ["red"],
    completenessCritic: false,
    verifyRedVotes: 0,
  },
  standard: {
    models: {
      loadDraft: "sonnet",
      draft: null,
      enumerate: "opus",
      stress: "sonnet",
      challenge: null,
      panel: "opus",
      verdict: null,
    },
    effort: { challenge: "high", verdict: "high" },
    // cost is NOT a standing lens: its one structural check (model-routing fit) is
    // folded into the architect persona, and the deeper token/spend profile is
    // low-signal for most pre-implementation architectures at this stage. It runs
    // only at `deep`, or when a caller names it via args.lenses for a feature that
    // genuinely introduces a cost surface.
    personas: ["end-user", "developer-experience", "architect", "security"],
    defaultBands: null, // all bands
    completenessCritic: false,
    verifyRedVotes: 0,
  },
  deep: {
    models: {
      loadDraft: "sonnet",
      draft: null,
      enumerate: "opus",
      stress: "opus",
      challenge: null,
      panel: "opus",
      verdict: null,
    },
    effort: { challenge: "high", verdict: "high" },
    personas: [
      "end-user",
      "developer-experience",
      "architect",
      "security",
      "cost",
    ],
    defaultBands: null,
    completenessCritic: true,
    verifyRedVotes: 2,
  },
};
// Accept the caller's phrasing on both axes: `rigor` or `cost` as the key, and
// low|medium|high as aliases for quick|standard|deep. One dial, several names.
const TIER_ALIAS = { low: "quick", medium: "standard", high: "deep" };
function resolveTier(raw) {
  if (!raw) return "standard";
  const key = String(raw).toLowerCase();
  const name = TIER_ALIAS[key] || key;
  if (!TIERS[name]) {
    throw new Error(
      "Unknown rigor/cost tier '" +
        raw +
        "'. Use quick|standard|deep (or low|medium|high).",
    );
  }
  return name;
}

// ---- inputs -------------------------------------------------------------
// args: { feature: string, anchors?: string|string[], draftPath?: string, personaDir?: string }
// Tolerate args arriving as a JSON string as well as a live object.
let input = args;
if (typeof input === "string") {
  try {
    input = JSON.parse(input);
  } catch {
    input = { feature: input };
  }
}
if (!input || !input.feature) {
  throw new Error(
    "architecture-stress-test needs args.feature (the intent/issue text). Optional: args.anchors (entrypoints/files), args.draftPath (existing draft to validate).",
  );
}
const feature = String(input.feature);
const anchors = Array.isArray(input.anchors)
  ? input.anchors.join("\n- ")
  : input.anchors || "(none provided — discover them)";

// The Panel phase reads the reviewer personas from disk. They ship inside this
// skill under personas/. PERSONA_DIR is that directory relative to the session
// cwd (the consuming repo root) — override via args.personaDir if you install
// the skill somewhere else. Adjust the default to your install path.
const PERSONA_DIR = String(
  input.personaDir ||
    "skills/experimental-architecture-stress-test/personas",
).replace(/\/+$/, "");

// Optional: args.rigor (alias args.cost) — the cost/rigor dial (see TIERS).
const tierName = resolveTier(input.rigor ?? input.cost);
const tier = TIERS[tierName];
const MODELS = tier.models;
log("Cost/rigor tier: " + tierName + ".");

// Optional: args.bands — restrict stressing to these bands (e.g. ["red"]).
// Precedence: an explicit args.bands wins; otherwise the tier's defaultBands
// applies (quick stresses red only). For re-validation runs after a
// REVISE/REDESIGN verdict, enumeration still covers all bands (so the flow set
// stays comprehensive and comparable), but only the selected bands are stressed
// and judged. A verdict from a filtered run validates those bands only — not a
// full KEEP.
const explicitBands =
  Array.isArray(input.bands) && input.bands.length > 0
    ? input.bands.map(String)
    : null;
const activeBands = explicitBands || tier.defaultBands;
const bandFilter = activeBands ? new Set(activeBands) : null;

// Optional: args.lenses — override the tier's reviewer set for THIS run. The seam
// (vs. a fixed per-tier list) exists precisely for cost: pull the cost lens in for
// a feature with a real cost surface without paying for the whole `deep` tier, or
// narrow to one lens when you only care about one angle.
const KNOWN_LENSES = [
  "end-user",
  "developer-experience",
  "architect",
  "security",
  "cost",
];
const lensOverride =
  Array.isArray(input.lenses) && input.lenses.length > 0
    ? input.lenses.map(String)
    : null;
if (lensOverride) {
  const bad = lensOverride.filter((l) => !KNOWN_LENSES.includes(l));
  if (bad.length > 0) {
    throw new Error(
      "Unknown reviewer lens(es) in args.lenses: " +
        bad.join(", ") +
        ". Known: " +
        KNOWN_LENSES.join(", "),
    );
  }
  log("Panel lens override: " + lensOverride.join(", ") + ".");
}
const activeLenses = lensOverride || tier.personas;

// ---- schemas ------------------------------------------------------------
const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["spec", "assumedInvariants", "concepts"],
  properties: {
    spec: {
      type: "string",
      description:
        "Concrete, close-to-real-code architecture: public APIs, prod/test call graphs, seams. Markdown.",
    },
    assumedInvariants: {
      type: "array",
      items: { type: "string" },
      description: "What the design assumes is always true.",
    },
    concepts: {
      type: "array",
      description: "Each new concept the feature introduces.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "carriesData", "lifecycle"],
        properties: {
          name: { type: "string" },
          carriesData: {
            type: "string",
            description: "The data this concept carries (shape/type).",
          },
          lifecycle: {
            type: "string",
            description: "How it is created, mutated, and destroyed.",
          },
        },
      },
    },
  },
};

const FLOWS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["flows"],
  properties: {
    flows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "useCase", "band", "description"],
        properties: {
          id: { type: "string" },
          useCase: { type: "string" },
          band: { type: "string", enum: ["green", "yellow", "red"] },
          description: { type: "string" },
        },
      },
    },
  },
};

const FLOW_FINDING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["flowId", "band", "modeled", "severity", "evidence"],
  properties: {
    flowId: { type: "string" },
    band: { type: "string", enum: ["green", "yellow", "red"] },
    modeled: {
      type: "boolean",
      description:
        "Does the draft define correct, explicit behavior for this flow?",
    },
    unmodeledAssumption: {
      type: ["string", "null"],
      description:
        "If not modeled: the assumption the design leans on that it does not actually guarantee.",
    },
    breaks: {
      type: ["string", "null"],
      description:
        "What goes wrong concretely when this flow runs against the draft.",
    },
    severity: { type: "string", enum: ["low", "med", "high"] },
    evidence: {
      type: "string",
      description: "Why this verdict — point at the part of the draft.",
    },
  },
};

// Deep-tier refutation of an unmodeled RED finding: an independent agent argues
// the finding is WRONG (the draft does model the flow). refuted=true means the
// finding does not survive scrutiny.
const REFUTE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["refuted", "reason"],
  properties: {
    refuted: {
      type: "boolean",
      description:
        "True ONLY if the draft demonstrably DOES model this flow — i.e. the not-modeled finding is wrong. Default false when uncertain.",
    },
    reason: {
      type: "string",
      description:
        "Point at the exact part of the draft that models (or fails to model) the flow.",
    },
  },
};

const CHALLENGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["challenges"],
  properties: {
    challenges: {
      type: "array",
      description:
        "One entry per load-bearing assumption or new mechanism in the draft.",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "assumption",
          "tracedRequirement",
          "problemShape",
          "priorArt",
          "verdict",
          "machineryAtStake",
          "rationale",
        ],
        properties: {
          assumption: {
            type: "string",
            description: "The assumption or design choice being challenged.",
          },
          tracedRequirement: {
            type: ["string", "null"],
            description:
              "The actual requirement this serves (quote/paraphrase it), or null if it cannot be traced — i.e. it is inherited (aesthetic, momentum, copied pattern).",
          },
          problemShape: {
            type: "string",
            description:
              "The underlying problem shape in plain terms (e.g. 'concurrent structured storage with integrity', 'ordered event delivery', 'cache invalidation', 'full-text search').",
          },
          priorArt: {
            type: "string",
            description:
              "Existing technology, well-known pattern, or in-repo precedent that already solves this shape — or 'none found'.",
          },
          verdict: {
            type: "string",
            enum: ["keep", "simplify", "replace", "generalize"],
          },
          machineryAtStake: {
            type: "string",
            description:
              "What machinery in the draft gets deleted or shrunk if this challenge is adopted.",
          },
          rationale: { type: "string" },
        },
      },
    },
  },
};

const PERSONA_FINDING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lens", "concerns", "suggestions", "verdict"],
  properties: {
    lens: { type: "string" },
    concerns: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "mustFix", "tiedTo"],
        properties: {
          summary: { type: "string" },
          mustFix: { type: "boolean" },
          tiedTo: {
            type: "string",
            description:
              "The flow, seam, concept, or boundary this is tied to.",
          },
        },
      },
    },
    suggestions: { type: "array", items: { type: "string" } },
    verdict: { type: "string", description: "Short per-lens verdict." },
  },
};

const VERDICT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clusters", "verdict", "summary"],
  properties: {
    clusters: {
      type: "array",
      description:
        "Findings grouped by shared root cause. A cluster with structural=true spanning many findings is the redesign signal.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["rootCause", "findingRefs", "structural"],
        properties: {
          rootCause: { type: "string" },
          findingRefs: {
            type: "array",
            items: { type: "string" },
            description:
              "flowIds and/or persona-lens concern summaries in this cluster.",
          },
          structural: {
            type: "boolean",
            description:
              "Does this cause require a design change vs. a local patch?",
          },
        },
      },
    },
    verdict: { type: "string", enum: ["KEEP", "REVISE", "REDESIGN"] },
    challengeResolutions: {
      type: "array",
      description:
        "One entry per assumption challenge: adopt or reject it, with the reason. An unresolved replace/simplify challenge blocks KEEP.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["assumption", "resolution", "reason"],
        properties: {
          assumption: { type: "string" },
          resolution: {
            type: "string",
            enum: [
              "adopt-replace",
              "adopt-simplify",
              "adopt-generalize",
              "reject-keep",
            ],
          },
          reason: { type: "string" },
        },
      },
    },
    reviseFixes: {
      type: "array",
      items: { type: "string" },
      description: "If REVISE: the targeted local fixes.",
    },
    redesignCause: {
      type: ["string", "null"],
      description:
        "If REDESIGN: the structural cause to carry as the new constraint.",
    },
    correctedDirection: {
      type: ["string", "null"],
      description:
        "If REDESIGN: the direction the corrected design should take.",
    },
    summary: { type: "string" },
  },
};

// ---- prompts ------------------------------------------------------------
const ADVERSARIAL =
  "Adopt an adversarial stance: the architecture is guilty until proven to handle the flow. If the draft does not EXPLICITLY define correct behavior for the case, mark it not modeled — do not give it the benefit of the doubt.";

function draftPrompt() {
  return [
    "Produce a concrete, pre-implementation architecture for the feature below, using the approach of the `experimental-architecture-spec` skill (public APIs, production and test call graphs, seams and adapters — close-to-real-code pseudocode, not prose).",
    "",
    "Beyond the spec, you MUST make two things explicit, because the next phases stress them:",
    "1. assumedInvariants — everything the design treats as always-true.",
    "2. concepts — for EACH new concept the feature introduces (a new data type, a new lifecycle, a new trust or cost surface), state the data it carries and its full lifecycle. If you are reusing an existing path for a new concept, say so plainly — that is exactly what later phases will test.",
    "",
    "Feature:",
    feature,
    "",
    "Anchors (entrypoints / files to ground the design):",
    "- " + anchors,
  ].join("\n");
}

function loadDraftPrompt(path) {
  return [
    "Read the existing architecture draft at the path below and restate it faithfully in the required structured shape. Do not redesign it — capture what is there, including its assumed invariants and, for each new concept, the data it carries and its lifecycle. If those are implicit, surface them as written.",
    "",
    "Draft path: " + path,
  ].join("\n");
}

function enumeratePrompt(draft) {
  return [
    "You are enumerating the flows that will be used to stress-test a feature architecture BEFORE it is built. Produce a thorough, concrete flow set across all three bands. Do not evaluate them yet — just enumerate.",
    "",
    "Bands:",
    "- green: the happy path(s).",
    "- yellow: expected-but-degraded — slow/large/partial input, reload mid-task, retry, empty or duplicate input.",
    "- red: adversarial/failure — cancel or remove mid-operation, concurrency on shared state, malformed/malicious input, crash mid-write, AND inputs of a KIND the design may have silently assumed away (e.g. binary where the path models text, multi-actor where it models one).",
    "",
    "Cover every use case the feature implies. Err toward more red and yellow flows — those are where architectures fail.",
    "",
    "Feature: " + feature,
    "",
    "Assumed invariants the design is leaning on:",
    "- " + draft.assumedInvariants.join("\n- "),
    "",
    "Concepts introduced: " + JSON.stringify(draft.concepts),
  ].join("\n");
}

function stressPrompt(flow, draft) {
  return [
    "Run this single flow against the architecture draft and decide whether the draft defines correct, explicit behavior for it.",
    ADVERSARIAL,
    "",
    "Flow [" + flow.band + "] " + flow.id + " — " + flow.useCase,
    flow.description,
    "",
    "Architecture draft (spec):",
    draft.spec,
    "",
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
    "",
    "Answer: is this flow modeled? If not, name the unmodeled assumption the design leans on, what concretely breaks, the severity, and the evidence (which part of the draft).",
  ].join("\n");
}

function completenessCriticPrompt(draft, existingFlows) {
  return [
    "A first pass already enumerated the flows below to stress-test this architecture. Your job is NOT to re-list them — it is to find what that pass MISSED. The costliest architecture failures come from an input KIND the design silently assumed away, which an enumeration anchored to the design's own framing tends to skip.",
    "",
    "Look specifically for missing CLASSES of flow, not variations of what is already listed:",
    "- a band that is thin or absent (usually red/yellow — adversarial and degraded cases).",
    "- an input KIND the design models one way and would break on another (binary where it assumes text, multi-actor where it assumes one, unbounded where it assumes small).",
    "- a lifecycle moment no flow exercises (crash mid-write, cancel/removal mid-operation, concurrent mutation of shared state, reload/resume).",
    "",
    "Return ONLY the additional flows — the classes the first pass did not cover. If the first pass was genuinely complete, return an empty flows array. Do not evaluate them yet.",
    "",
    "Feature: " + feature,
    "",
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
    "",
    "Flows the first pass already covers: " + JSON.stringify(existingFlows),
  ].join("\n");
}

function refutePrompt(finding, flow, draft) {
  return [
    "A prior reviewer judged that this architecture draft does NOT model the flow below. Your job is to REFUTE that: argue, from the draft, that the design DOES define correct behavior for this flow after all.",
    "This is a check on a high-severity finding before it drives a redesign — so be honest, not contrarian. If the draft genuinely does not model the flow, say the finding stands (refuted=false). Default to refuted=false when you are uncertain: the burden is on showing the draft explicitly handles the case.",
    "",
    "Flow [" + flow.band + "] " + flow.id + " — " + flow.useCase,
    flow.description,
    "",
    "The finding you are testing:",
    "- unmodeled assumption: " +
      (finding.unmodeledAssumption || "(none given)"),
    "- what breaks: " + (finding.breaks || "(none given)"),
    "",
    "Architecture draft (spec):",
    draft.spec,
    "",
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
    "",
    "Answer: does the draft actually model this flow (refuted=true), or does the finding stand (refuted=false)? Point at the exact part of the draft.",
  ].join("\n");
}

function challengePrompt(draft) {
  return [
    "You are challenging the FOUNDATIONS of a feature architecture before it is built. Your job is NOT to find bugs in the design as-given — other agents do that. Your job is to question whether the design is solving the right problem in the right shape.",
    "",
    "Method, for each load-bearing assumption and each new concept/mechanism:",
    "1. TRACE it to an actual requirement. Quote or paraphrase the requirement it serves. If you cannot trace it, it is inherited — aesthetic, momentum, or a copied pattern — and must be flagged with tracedRequirement: null.",
    "2. DISTILL the problem shape in plain terms: what generic problem is this machinery actually solving? (e.g. 'concurrent structured storage with integrity', 'ordered event delivery', 'sync/replication', 'cache invalidation', 'access control'.)",
    "3. MAP the shape to prior art: an existing technology, a well-known pattern, or a precedent already in this repo (check the anchors) that solves it. Ask: if we adopted the boring existing solution, what fraction of this design's machinery would be deleted?",
    "4. RECOMMEND one of: keep (traced to a requirement no existing solution covers, shape is right), simplify (real requirement, overbuilt solution), replace (inherited assumption or already-solved shape; adopt the named prior art), or GENERALIZE (the mechanism is a hardcoded special case of a shape the system needs repeatedly; name the general primitive/seam and the existing instances it would unify).",
    "",
    "Challenge in BOTH directions — the two failure modes are duals:",
    "- OVERCOMPLICATION: machinery that traces to no requirement, or re-solves a shape existing tech covers. Verdict: simplify/replace.",
    "- UNDER-GENERALIZATION: a fixed enum/allowlist/one-off where the product treats the same category as open and extensible elsewhere (if extensions can contribute tools/UI/resources, why is THIS category a closed list?), or the Nth bespoke instance of a shape the repo already assembles differently in two other places, or prior art that solves the GENERAL problem while the draft hand-rolls a special case of it. Verdict: generalize — name the registry/scope/seam that replaces the special case, with the same trust constraints carried as schema metadata rather than hardcoding.",
    "",
    "Adversarial stance: the design is guilty of overcomplication until each piece of machinery is traced to a requirement that no existing solution covers — and guilty of special-casing until each fixed list is traced to a reason the category must be closed. A recommendation that deletes machinery, or replaces a special case with a primitive the product already needs, is the most valuable output you can produce. Do not pad the list with token 'keep' entries for trivia — challenge the assumptions the design would be expensive to walk back.",
    "",
    "Feature: " + feature,
    "",
    "Anchors (in-repo precedents to check for prior art):",
    "- " + anchors,
    "",
    "Architecture draft (spec):",
    draft.spec,
    "",
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
  ].join("\n");
}

function panelPrompt(persona, draft, realFindings, challenges) {
  return [
    "You are reviewing a feature architecture BEFORE implementation. First, Read the reviewer persona file below and FULLY adopt it — its Required Context, What To Check, Operating Rules, and Response Shape. Then review strictly through that lens only.",
    "",
    "Persona file: " + PERSONA_DIR + "/" + persona.file,
    "",
    "Architecture draft (spec):",
    draft.spec,
    "",
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
    "",
    "Stress findings already surfaced (flows the draft does not model):",
    JSON.stringify(realFindings),
    "",
    "Assumption challenges already surfaced (requirement-tracing + problem-shape + prior-art analysis — weigh these through your lens too):",
    JSON.stringify(challenges),
    "",
    'Return your concerns (must-fix vs optional, each tied to a flow/seam/concept/boundary) and concrete suggestions, per your persona Response Shape. Set lens to "' +
      persona.lens +
      '".',
  ].join("\n");
}

function verdictPrompt(
  draft,
  flowFindings,
  panel,
  missingLenses,
  coverageNote,
  challenges,
) {
  return [
    "You are rendering the final verdict on a feature architecture BEFORE implementation. Be adversarial: only KEEP if the draft handles every red flow.",
    "",
    "THE LOAD-BEARING STEP IS CLUSTERING. A pile of independent bugs and a wrong architecture look identical until you group findings by root cause. Cluster ALL findings (flow findings + persona concerns) by shared cause. If many findings trace to ONE unmodeled assumption, that is a structural cluster and the verdict is REDESIGN — not a list of patches.",
    "",
    "Verdict rules:",
    "- KEEP: every red flow is modeled; no structural cluster; coverage is complete.",
    "- REVISE: findings are local and independent; list the targeted fixes.",
    "- REDESIGN: one or more clusters are structural; name the cause to carry as the new constraint and the corrected direction.",
    "- Coverage gaps block KEEP: a flow finding marked NOT EVALUATED was never tested, and any lens listed below as missing never reviewed the design — treat these as open risk, never as a pass.",
    "- ASSUMPTION CHALLENGES ARE FIRST-CLASS FINDINGS. A 'replace' or 'generalize' challenge that survives your scrutiny — a load-bearing assumption that traces to no requirement, whose problem shape is already solved by named prior art, or a hardcoded special case of a primitive the system needs generally — is a structural cluster BY DEFINITION, and the corrected direction should adopt the prior art / the general primitive rather than elaborate mechanisms on the current shape. Elaborating mechanisms on a wrong shape, and hardening a special case that should be a seam, are the failures this phase exists to stop. Resolve EVERY challenge explicitly in challengeResolutions (adopt or reject, with the reason); an unresolved 'replace', 'generalize', or 'simplify' challenge blocks KEEP.",
    "",
    "Lenses that did NOT report (coverage gaps): " +
      (missingLenses && missingLenses.length > 0
        ? missingLenses.join(", ")
        : "none"),
    coverageNote ? "\nRun scope note: " + coverageNote : "",
    "",
    "Architecture draft (spec):",
    draft.spec,
    "Assumed invariants: " + JSON.stringify(draft.assumedInvariants),
    "Concepts: " + JSON.stringify(draft.concepts),
    "",
    "Assumption challenges (requirement-tracing + problem-shape + prior-art): " +
      JSON.stringify(challenges),
    "",
    "Flow findings: " + JSON.stringify(flowFindings),
    "",
    "Panel findings: " + JSON.stringify(panel),
  ].join("\n");
}

// ---- run ----------------------------------------------------------------
// A null model means "inherit the session model" — pass it by OMITTING the key,
// not by sending model: null, so judgment steps still float up to the session.
const withModel = (step, opts) =>
  MODELS[step] ? { ...opts, model: MODELS[step] } : opts;

phase("Draft");
const draft = input.draftPath
  ? await agent(
      loadDraftPrompt(String(input.draftPath)),
      withModel("loadDraft", {
        schema: DRAFT_SCHEMA,
        phase: "Draft",
        label: "load-draft",
      }),
    )
  : await agent(
      draftPrompt(),
      withModel("draft", {
        schema: DRAFT_SCHEMA,
        phase: "Draft",
        label: "draft",
      }),
    );

if (!draft)
  throw new Error("Draft phase produced no architecture; cannot stress-test.");
log(
  "Draft ready: " +
    draft.concepts.length +
    " new concept(s), " +
    draft.assumedInvariants.length +
    " assumed invariant(s).",
);

phase("Challenge");
// Runs concurrently with the Stress phase (independent inputs); awaited before
// the Panel so personas and the verdict see the challenges. Inherits the
// session model — requirement-tracing and problem-shape mapping is one of the
// two judgment-critical steps of this workflow (see MODELS).
const challengePromise = agent(
  challengePrompt(draft),
  withModel("challenge", {
    schema: CHALLENGE_SCHEMA,
    phase: "Challenge",
    label: "challenge-assumptions",
    effort: tier.effort.challenge,
  }),
);

phase("Stress");
const flowSet = await agent(
  enumeratePrompt(draft),
  withModel("enumerate", {
    schema: FLOWS_SCHEMA,
    phase: "Stress",
    label: "enumerate-flows",
  }),
);
let allFlows = (flowSet && flowSet.flows) || [];

// Deep tier: a completeness-critic round. The failure this whole skill exists to
// catch is an input KIND the design silently assumed away — the exact thing a
// single enumeration pass, anchored to the design's own framing, is prone to
// miss. This second pass reviews the first flow set adversarially for the missing
// CLASS of flow (a band, an input kind, a multi-actor case) and appends what it
// finds. New flows are merged by id; duplicates from the critic are dropped.
if (tier.completenessCritic && allFlows.length > 0) {
  const extra = await agent(
    completenessCriticPrompt(draft, allFlows),
    withModel("enumerate", {
      schema: FLOWS_SCHEMA,
      phase: "Stress",
      label: "enumerate-critic",
    }),
  );
  // Dedupe critic flows against the first enumeration AND against each other:
  // grow `seen` as we accept, so two critic entries sharing an id aren't both
  // appended (which would stress the same flow twice).
  const seen = new Set(allFlows.map((f) => f.id));
  const added = [];
  for (const f of (extra && extra.flows) || []) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    added.push(f);
  }
  if (added.length > 0) {
    allFlows = allFlows.concat(added);
    log(
      "Completeness critic added " +
        added.length +
        " flow(s) the first pass missed (" +
        added.filter((f) => f.band === "red").length +
        " red).",
    );
  }
}

const flows = bandFilter
  ? allFlows.filter((f) => bandFilter.has(f.band))
  : allFlows;
if (bandFilter) {
  log(
    "Band filter active (" +
      [...bandFilter].join(", ") +
      "): stressing " +
      flows.length +
      " of " +
      allFlows.length +
      " enumerated flows. This verdict validates the selected bands only.",
  );
}
// Guard the silent-success this skill exists to catch: with no flows, the run
// would sail through panel + verdict reporting a "validated" architecture that
// was never actually stressed.
if (flows.length === 0) {
  throw new Error(
    allFlows.length === 0
      ? "Flow enumeration produced no flows; the architecture was not stress-tested. Aborting rather than emitting a verdict that implies it was."
      : "The band filter (" +
          [...(bandFilter || [])].join(", ") +
          ") matched none of the " +
          allFlows.length +
          " enumerated flows. Aborting rather than emitting a verdict on zero stressed flows.",
  );
}
log(
  "Enumerated " +
    flows.length +
    " flows (" +
    flows.filter((f) => f.band === "red").length +
    " red).",
);

const stressRaw = await pipeline(flows, (flow) =>
  agent(
    stressPrompt(flow, draft),
    withModel("stress", {
      schema: FLOW_FINDING_SCHEMA,
      phase: "Stress",
      label: "stress:" + flow.band + ":" + flow.id,
    }),
  ),
);
// Anchor on `flows`, NOT on the pipeline output: iterating the source-of-truth
// flow list guarantees exactly one finding per enumerated flow even if pipeline
// returns a short or non-array result. A stress agent that errored/returned
// nothing must NOT be silently dropped — an unevaluated flow is "guilty until
// proven" and is folded in as not-modeled so it reaches the verdict and blocks a
// false KEEP on incomplete coverage.
const stressByIndex = Array.isArray(stressRaw) ? stressRaw : [];
let notEvaluated = 0;
const flowFindings = flows.map((flow, i) => {
  const finding = stressByIndex[i];
  if (finding) return finding;
  notEvaluated += 1;
  return {
    flowId: flow.id,
    band: flow.band,
    modeled: false,
    // Marks a coverage GAP, not a judged finding. Verify must skip these: a flow
    // that was never stress-tested cannot be "refuted" into modeled=true.
    stressFailed: true,
    unmodeledAssumption:
      "NOT EVALUATED — the stress agent failed or returned nothing",
    breaks: "Coverage gap: this flow was never actually stress-tested.",
    severity: flow.band === "red" ? "high" : "med",
    evidence: "Stress agent produced no result for this flow.",
  };
});

const unmodeled = flowFindings.filter((f) => !f.modeled);
log(
  unmodeled.length +
    " of " +
    flowFindings.length +
    " flows are NOT modeled by the draft" +
    (notEvaluated > 0
      ? " (" + notEvaluated + " never evaluated — coverage gap)"
      : "") +
    ".",
);

// Distinguish infrastructure failure from a design problem. Partial coverage is a
// legitimate outcome (gaps are surfaced and block KEEP below), but if EVERY flow
// failed to evaluate the stress phase did not actually run — there is nothing to
// judge. Abort, symmetric to the empty-flow guard, rather than emit a verdict that
// implies coverage of zero stressed flows.
if (notEvaluated === flows.length) {
  throw new Error(
    "Every stress agent failed — no flow was actually evaluated. Aborting (infrastructure failure, not a verdict) rather than reporting a design assessment on zero coverage.",
  );
}

const challengeSet = await challengePromise;
const challenges = (challengeSet && challengeSet.challenges) || [];
if (challenges.length === 0) {
  log(
    "WARNING: the challenge phase returned no assumption challenges — treat the verdict's problem-shape coverage as a gap, not a pass.",
  );
} else {
  log(
    challenges.length +
      " assumption challenge(s): " +
      challenges.filter((c) => c.verdict === "replace").length +
      " replace, " +
      challenges.filter((c) => c.verdict === "simplify").length +
      " simplify.",
  );
}

// Deep tier: adversarially verify the unmodeled RED findings before they drive a
// verdict. Each such finding gets independent refuters that argue the draft DOES
// model the flow. A UNANIMOUS refutation overturns the finding (modeled=true) so
// it no longer blocks KEEP — one primary agent's misread should not manufacture a
// structural cluster. A split vote leaves the finding standing but marks it
// disputed, so the verdict weighs it with that context rather than at face value.
// The adversarial floor holds: the default is that the finding survives.
if (tier.verifyRedVotes > 0) {
  phase("Verify");
  const flowById = new Map(flows.map((f) => [f.id, f]));
  const toVerify = flowFindings.filter(
    (f) =>
      !f.modeled &&
      !f.stressFailed &&
      f.band === "red" &&
      flowById.has(f.flowId),
  );
  if (toVerify.length > 0) {
    await parallel(
      toVerify.map((finding) => async () => {
        const flow = flowById.get(finding.flowId);
        const votes = await parallel(
          Array.from(
            { length: tier.verifyRedVotes },
            (_, k) => () =>
              agent(
                refutePrompt(finding, flow, draft),
                withModel("stress", {
                  schema: REFUTE_SCHEMA,
                  phase: "Verify",
                  label: "verify:" + finding.flowId + ":" + k,
                }),
              ),
          ),
        );
        const cast = votes.filter(Boolean);
        const refutedCount = cast.filter((v) => v.refuted).length;
        // Overturn only on a FULL quorum: every configured refuter must return
        // AND refute. Measuring unanimity over returned votes alone would let a
        // single surviving refuter (when the other errored and was filtered out)
        // clear a red gap the tier asked two independent agents to confirm —
        // violating "guilty until proven". A missing vote fails safe: it stands.
        const overturned =
          tier.verifyRedVotes > 0 && refutedCount === tier.verifyRedVotes;
        finding.verification = {
          votes: cast.length,
          refutedCount,
          overturned,
          disputed: !overturned && refutedCount > 0,
          reasons: cast.map((v) => v.reason),
        };
        if (overturned) {
          finding.modeled = true;
          finding.unmodeledAssumption = null;
          finding.breaks = null;
          finding.evidence =
            "Overturned in Verify: " +
            cast.length +
            "/" +
            cast.length +
            " refuters found the draft models this flow. " +
            finding.evidence;
        }
      }),
    );
    const overturnedN = toVerify.filter(
      (f) => f.verification && f.verification.overturned,
    ).length;
    const disputedN = toVerify.filter(
      (f) => f.verification && f.verification.disputed,
    ).length;
    log(
      "Verified " +
        toVerify.length +
        " unmodeled red finding(s): " +
        overturnedN +
        " overturned, " +
        disputedN +
        " disputed, " +
        (toVerify.length - overturnedN - disputedN) +
        " confirmed.",
    );
  }
}

phase("Panel");
// Recompute after Verify so an overturned finding no longer shows to the panel as
// an open gap; carries the verification annotations on the survivors.
const unmodeledForPanel = flowFindings.filter((f) => !f.modeled);
const PERSONAS = [
  { lens: "end-user", file: "end-user-advocate.md" },
  { lens: "developer-experience", file: "developer-experience-reviewer.md" },
  { lens: "architect", file: "architecture-reviewer.md" },
  { lens: "security", file: "security-trust-reviewer.md" },
  { lens: "cost", file: "cost-economics-reviewer.md" },
].filter((p) => activeLenses.includes(p.lens));
const panelRaw = await parallel(
  PERSONAS.map(
    (p) => () =>
      agent(
        panelPrompt(p, draft, unmodeledForPanel, challenges),
        withModel("panel", {
          schema: PERSONA_FINDING_SCHEMA,
          phase: "Panel",
          label: "panel:" + p.lens,
        }),
      ),
  ),
);
const panel = panelRaw.filter(Boolean);
// Surface, don't hide, a missing lens: a dropped persona means that perspective
// never reviewed the design. Same class as the flow coverage gap above.
const missingLenses = PERSONAS.filter((_, i) => !panelRaw[i]).map(
  (p) => p.lens,
);
if (missingLenses.length > 0) {
  log("WARNING: panel lenses that did not report: " + missingLenses.join(", "));
}

phase("Verdict");
// Scope note: a lower tier deliberately narrows coverage (quick stresses red-only
// and drops the end-user/dev-experience lenses). That is a chosen scope, not a
// failure — but the verdict must know, so a quick-tier KEEP is never mistaken for
// a full validation. Distinct from missingLenses, which are personas that were
// meant to run and failed.
const scopedOutLenses = KNOWN_LENSES.filter(
  (lens) => !activeLenses.includes(lens),
);
const coverageNote =
  [
    bandFilter
      ? "This run stressed ONLY the [" +
        [...bandFilter].join(", ") +
        "] band(s) of " +
        allFlows.length +
        " enumerated flows. Your verdict covers those bands only — never present it as full-coverage validation."
      : null,
    "Cost/rigor tier: " +
      tierName +
      "." +
      (scopedOutLenses.length > 0
        ? " Lenses NOT run at this tier (scoped out by design, treat as un-reviewed, not as passed): " +
          scopedOutLenses.join(", ") +
          "."
        : ""),
  ]
    .filter(Boolean)
    .join(" ") || null;
const verdict = await agent(
  verdictPrompt(
    draft,
    flowFindings,
    panel,
    missingLenses,
    coverageNote,
    challenges,
  ),
  withModel("verdict", {
    schema: VERDICT_SCHEMA,
    phase: "Verdict",
    label: "verdict",
    effort: tier.effort.verdict,
  }),
);
if (!verdict) {
  throw new Error(
    "Verdict phase produced no result; refusing to report a stress-test without a verdict.",
  );
}

// Enforce the KEEP bar in code, not just in the prompt: a KEEP that coexists with
// any coverage gap is self-contradictory, so override it to REVISE and surface the
// gaps. The model proposes; the harness is the quality floor.
const unmodeledRedFlows = flowFindings.filter(
  (f) => !f.modeled && f.band === "red",
);
const coverageGaps = [];
if (notEvaluated > 0) {
  coverageGaps.push(notEvaluated + " flow(s) were never evaluated");
}
if (unmodeledRedFlows.length > 0) {
  coverageGaps.push(unmodeledRedFlows.length + " red flow(s) are not modeled");
}
if (missingLenses.length > 0) {
  coverageGaps.push("panel lenses missing: " + missingLenses.join(", "));
}
if (verdict.verdict === "KEEP" && coverageGaps.length > 0) {
  log(
    "Coverage check overriding KEEP → REVISE: " + coverageGaps.join("; ") + ".",
  );
  verdict.verdict = "REVISE";
  verdict.reviseFixes = [
    "Close these coverage gaps before treating the architecture as validated: " +
      coverageGaps.join("; ") +
      ".",
    ...(verdict.reviseFixes || []),
  ];
  verdict.summary =
    "[KEEP rejected by coverage check — " +
    coverageGaps.join("; ") +
    "] " +
    verdict.summary;
}

log(
  "Verdict: " +
    verdict.verdict +
    " (" +
    verdict.clusters.length +
    " root-cause cluster(s)).",
);

return {
  feature,
  tier: tierName,
  draft,
  challenges,
  flows,
  flowFindings,
  panel,
  verdict,
};
