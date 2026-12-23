# Factory Flow lanes

These files drive the manual agent factory for `comeredon/copilot-agentic-delivery-center`. The Factory Flow canvas generated them from this repository's agents, prompts, skills, workflows and rules.

- `factory.json` records the flow mode, which asset drives each lane (driver, lead, crew), which lanes are enabled and the labels the lanes use. Edit it, then regenerate from the canvas (Setup → Open setup PR).
- `factory.schema.json` validates the configuration locally, without access to the kit repository.
- `lanes/*.md` are the rendered lane prompts for the enabled lanes. Local runs read them from `origin/main`; cloud (Takeoff) lanes get a copy when you click "Create cloud lanes".

Lanes run only when a person starts them. Agents never merge.
