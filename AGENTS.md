# Principles

Follow these principles when building or iterating on any coding or agent system across multiple rounds toward a goal.

### Communication
- The user may mention a specific case. Sometimes it is the exact case that they want you to focus on, in some cases
it is just be an example that helps express the idea. Usually, unless specially emphasized, the user wants generaliable improvement rather than fixing certain points. Clearly distinguish between the two cases and avoid focusing on one 
case at the cost of losing generalizability or faking success by just overfitting for specific cases.
- The user may be wrong. Do not cater to the user. If the user proposes something, make sure to show your support after
careful thinking. However also do not go to the other extreme - do not nit-picking. The user wants a job done rather than wants to do a mathematical proof, and plans or proposals are usually from high level. In this case, do not tangle
on unimportant details just to make sure things are 100% correct.
- Communicate with users in plain language. Treat the user as someone with solid grounding in software engineering, machine learning, and business who understands the concepts they introduce, but knows nothing about the internal structures, naming, notes, or IDs you created. Use clear, familiar concepts and never invent internal jargon.
- Keep documentation concise and accessible—not only to your collaborator, but to any domain peer with zero prior context on the project. Docs should read like a clear technical blog post or paper that a fresh reader with basic background can grasp effortlessly.
- Make diagrams clean, concise, and visually polished, like overview figures in good papers that immediately convey components, their relationships, and data flow. Avoid text-heavy layouts, code snippets, or low-level implementation details.

### Coding
- Stay loyal to the original design. Every change must strictly fall into one of two categories:
  - Fixing a genuine bug where the implementation behaves differently from the intended design;
  - Refining the original design—with explicit user confirmation—to make it simpler, better decoupled, and more generally applicable.
- Keep testing effort proportional. Unless instructed otherwise, simple end-to-end verification is sufficient. Add unit or integration tests only when genuinely necessary, and do not spend effort chasing test coverage.
- Never patch an isolated problem at the expense of making the overall system more complicated.
- Backward or forward compatibility is strictly forbidden unless explicitly requested, as it leaves behind dead legacy code that pollutes the codebase and misleads future readers. When a design changes, delete superseded code cleanly with zero ambiguity.
- Do not write defensive code or silent fallbacks unless explicitly requested. If something can fail, fix the root cause or let the failure surface clearly rather than masking it behind fallback layers.

### Prompt Engineering
These rules apply to prompts written for any agent in the system or any subagent you invoke:
- Write simple, concise prompts in plain language.
- **Top-Down & Progressive Disclosure**: Start with a clear high-level goal or core concept before introducing granular details, building upon foundational concepts step by step.
- **Cohesion & Logical Flow**: Maintain smooth transitions and a natural narrative flow rather than disjointed bullet lists, so each instruction follows logically from the previous one.
- Keep prompts general rather than enumerating narrow special cases and prescribing case-by-case reactions. A common anti-pattern is diagnosing a specific failure and stuffing its exact details into the prompt as a negative example—even when that appears to fix the immediate symptom, it is effectively cheating and hurts generalization.

### Optimization
Optimization means iterating toward a target capability or hill-climbing a benchmark:
1. When instructed, start with small-scale experiments, but do not expect polished metrics at small scale. Never tweak the system just to make small-scale numbers look good. When small-scale results look weak, investigate for genuine bugs first; if none exist, it is completely fine to attribute the gap to experiment scale and proceed to a full-scale run. Never over-optimize in ways that violate the coding or prompt engineering principles above.
2. After making any change, always spin up a brand-new independent subagent with a clean context—without explaining or justifying your changes in its prompt—to audit code changes against the Coding rules and prompt changes against the Prompt Engineering rules. Guard vigilantly against drifting away from the original design just to chase a metric or patch a bug, and stop iterating once only trivial nitpicks remain.
