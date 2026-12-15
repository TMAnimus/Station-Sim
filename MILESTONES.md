# Milestones

This is the build plan for Station Sim, from the first slice to a releasable game. [spec.json](spec.json) is the source of truth for scope and acceptance tests for milestones M0–M4. This file expands that plan into deliverables, tests and order of work. If the two disagree, fix whichever is wrong in the same commit, so they never drift apart.

| # | Milestone | Session | Status |
|---|---|---|---|
| M0 | First vertical slice | — | **Done** (2026-12-15) |
| M1 | Grid, air and water | 1 | Next |
| M2 | Failures with causes, occupants and life support | 2 | Planned |
| M3 | Economy and the bootstrap milestone | 3 | Planned |
| M4 | Replay, hashing and the tick budget | 4 | Planned |
| L1–L6 | Crew, rivals, expansion, scenarios, multiplayer, release | Later | Outside the current spec |

**The overall goal for M0–M4:** a baseline scripted operator brings one station to self-sustaining within 12 simulated months on at least 15 of 20 seeds. Every replay of the same seed and commands gives an identical state hash, and a world of 100 stations runs in under 50 ms per tick.

The spec groups M1 and M2 as "sessions 1–2". They are split here so each has a clear end point; the order between them can flip if that turns out to be easier.

---

## Rules that apply to every milestone

These come from the spec's constraints. Every milestone must keep them true, and a milestone is not done if it breaks one.

1. **Determinism.** The simulation core has no wall clock, no `Math.random` and no fractional numbers in its state. It visits modules and links in id order and breaks every tie by id. All randomness comes from the one seeded generator stored in the state.
2. **Exact conservation.** Every conserved quantity (energy now; gases and water from M1) has a ledger of sources and sinks. "Present = starting + sources − sinks" holds with a difference of exactly 0, checked by tests and shown in the debug view header.
3. **Commands are the only input.** Everything that changes the world arrives as a tick-stamped command. A player and a scripted operator send exactly the same commands.
4. **The server is the only authority.** Browsers display snapshots and send commands; they never run the simulation.
5. **Tunables live in config.json.** New settings are validated at start-up, documented in the [README](README.md) table, and placed in the `sim` section (part of the hash) or the `server` section (not part of it) as appropriate.
6. **Fixed physics sub-step.** Physics advances in `sim.physicsStepSeconds` steps, and changing time per tick must never change the outcome. The existing test that compares one 600 s tick against ten 60 s ticks must keep passing.
7. **Original content.** No names, art, scenarios or layouts from Earth Orbit Stations.

**Definition of done for each milestone:**
- Every acceptance test listed for the milestone passes when actually run, not judged from reading the code.
- `npm test` and `npm run typecheck` are clean.
- The README and config table are updated.
- spec.json matches what was built.
- The work is committed, and this table's status is updated.

---

## M0 — First vertical slice ✅

**Done 2026-12-15.** A six-module starter station ticks on the server with power and heat solved, shown live in a browser debug view.

### What exists
- **Simulation core** (`packages/sim`):
  - integer helpers that stay exact past 2⁵³
  - a seeded xoshiro128** generator
  - a canonical state hash
  - a six-type module catalogue in real units
  - the `starter-station` scenario
  - config validation
  - an orbit model with eclipse
  - power and heat solvers
  - an overheat and brownout protection model with restart margins (hysteresis)
  - an energy conservation audit
- **Server** (`packages/server`): reads `config.json`, runs at a fixed pace with a catch-up limit, broadcasts snapshots over WebSocket, accepts `fail` and `repair` commands, and keeps an in-memory command log.
- **Debug view** (`packages/client`):
  - the live module graph, with temperature, status, charge and flows on each link
  - a header showing tick, simulated time, orbit, pace, conservation, tick cost and state hash
  - a module inspector with Fail and Repair buttons
  - an event log
- **Tests:** 24 tests covering integer maths, the generator, hashing, orbit, config validation, determinism, conservation over 20,000 ticks, tick-size independence, steady state, the radiator-failure cascade, and solar-failure brownouts.

### Accepted by
- Driving the debug view in headless Edge: failing the radiator made the lab overheat first, then the habitat, and repair recovered both.
- A second config file running at 120 s per tick and 25 ticks/s.
- A bad config file being refused with each problem named.
- All tests passing.

### Known limits carried forward
- Links are hand-written in the scenario. M1 replaces them with the grid.
- Coolant is driven by a named pump on specific links. M1 replaces this with station-wide pump capacity.
- A failed radiator drops to about −134 °C because nothing warms it. That is physically consistent, but heaters or a freeze failure may be wanted later.
- The tick costs about 42 µs for 6 modules. Scaled naively to the M4 world that is about 70 ms against a 50 ms budget.

---

## M1 — Grid, air and water (session 1)

**Goal:** stations are built on a grid, and all four networks (power, heat, air, water) flow across every shared side with exact conservation.

### Deliverables

**1. Grid layout**
- Each scenario sets its grid size; every module sits in one cell (one-cell footprint for now).
- Links are derived, not written: two modules sharing a side are linked, and no other pairs are. Links are rebuilt in a fixed order whenever the layout changes.
- Every side has the same standard ratings (power capacity, heat conduction, coolant conductance, air and water flow), set once in the catalogue or config rather than per link.
- New commands `place` (type, cell) and `remove` (cell). Placing outside the grid or on an occupied cell is rejected with an event. In M1 these are free and instant; M3 adds cost, launch delivery and installation labour.
- The starter station is converted to a grid layout. The debug view draws the grid, places modules by cell, and shows empty cells.

**2. Open-side rule**
- A solar wing or radiator works only while at least one side faces an empty cell or the grid edge. An empty interior cell counts as open even if it is enclosed.
- One open side gives full output; more open sides give no bonus.
- Covering the last open side stops output and raises an event naming the module that blocked it. Uncovering it raises a matching event.

**3. Coolant by pump capacity**
- Coolant conductance on every link scales with the station's working pump capacity, from 0 to the full rating. Losing a pump weakens cooling everywhere at once.

**4. Air network**
- Each module holds whole-number amounts of each gas: oxygen, nitrogen, carbon dioxide (proposed unit: millimoles). It has a fixed internal volume, and pressure is derived from the amount of gas, the volume and the temperature.
- Links move gas from higher to lower pressure, never past equal pressure, like the existing solvers. Each gas moves in proportion to its share of the mix.
- Hatches: each side can be sealed by command (`seal` / `unseal`). A sealed side carries no air, but power, heat and water still cross it. (This is a proposal to confirm while building; the grid rule says a side carries everything, and hatches are the one exception that makes a breach survivable.)
- Venting: a `vent` command, or a hull breach failure, opens a module to vacuum. Gas leaving the station is booked as a sink in the ledger.

**5. Water network**
- Each module holds whole-number amounts of potable water and waste water, each with a capacity.
- Water moves toward equal fill level across links, limited per side.
- Gains and losses (delivered, consumed, recovered, vented) are all ledger entries.

**6. Conservation for every quantity**
- The audit grows from energy only to energy, each gas and each water type, each with its own source and sink ledger.
- The debug view header shows one combined conservation status, and the inspector shows each quantity.

**7. Debug view additions**
- Per module: pressure and gas mix, water levels.
- Per side: air and water flow.
- Hatch state.
- Buttons for Vent and Seal.

### Acceptance tests (from the spec)
- [ ] Load a grid scenario: a link exists between every pair of modules sharing a side and nowhere else. Moving one module to a cell with no neighbours removes all its links.
- [ ] Placing a module outside the grid or on an occupied cell is rejected with an event.
- [ ] Cover the last open side of a radiator: it stops shedding heat and an event names the blocking module. Uncover it and shedding resumes.
- [ ] Run the conservation test for 100,000 ticks with failures and venting enabled: for energy, each gas and water, starting total + sources − sinks = final total, with a difference of exactly 0.
- [ ] In the debug view, open a module to vacuum: its pressure and its neighbours' pressure fall over the following ticks.

### Additional tests to write
- [ ] Sealing a hatch stops air crossing that side but not power or heat.
- [ ] Pressure solver: two connected modules with different pressures reach equal pressure without overshooting, at any step length.
- [ ] Removing and re-placing a module gives the same derived links and the same hash as if it had never moved.
- [ ] The 1×600 s versus 10×60 s equivalence test still passes with all four networks running.
- [ ] Integer safety: the largest expected station (100 modules at maximum fill) keeps every quantity under 2⁵³, with headroom.

### Design decisions to settle while building
- Units for gas and water that keep the numbers comfortably whole without nearing 2⁵³.
- Whether air temperature and module (structure) temperature are one value or two. One is simpler; the proposal is one.
- Whether hatches (above) are in. They are an exception to "a side carries everything".

### Risks
- Fast events: a large breach empties a module within one 60 s sub-step. The solver stays stable, but the drama is compressed. A shorter `physicsStepSeconds` is the escape valve, at a cost in speed.
- Four networks make each tick roughly twice as expensive. Measure it before M4.

---

## M2 — Failures with causes, occupants and life support (session 2)

**Goal:** things break on their own, every failure can be traced back to its root cause, and a crew headcount makes life support matter.

### Deliverables

**1. Causes on every event**
- Each event carries the id of the event that caused it (`causeId`, or none for a root cause such as a random failure or a command).
- Overheat records the event that removed its cooling: a pump failure, a radiator failure, or a covered open side.
- Brownout records the event that cut its supply.
- Air alarms record the breach or life-support failure behind them.
- The server keeps enough history to walk every chain back to its root, even past the visible log limit.

**2. Cause chains in the debug view**
- Clicking a failed or alarmed module shows the chain back to the root, one line per step, each with its tick and simulated time.

**3. Random failures (seeded)**
- Each module type has a base failure rate, and the chance rises with wear (operating hours since install or last repair).
- Draws come only from the state's seeded generator, in module-id order, so failures replay exactly.
- A `failure rate multiplier` in `config.json` lets testing and balancing turn failures off or up.

**4. Headcount occupants**
- Each module has an occupant count, capped by type (habitats hold most).
- Occupants consume oxygen, potable water and food, and give off carbon dioxide, waste water and body heat. Starting figures follow published crew data: per person per day, about 0.84 kg of oxygen and 1 kg of carbon dioxide out, with roughly 2.5–3.5 litres of drinking water. These are rounded and tunable.
- Occupants supply labour-hours. M2 spends labour on repairs; M3 adds installation and contracts.

**5. Life-support modules** (new catalogue types, original names)
- An oxygen generator: electrolysis, turning water and power into oxygen, plus hydrogen vented as a sink.
- A carbon dioxide scrubber.
- A water recovery unit: waste water back to potable, at less than 100% efficiency.
- A food store (food is consumed, never recovered).
- Each has power draw, heat output and a failure rate, so life support depends on power and cooling, which is where cascades come from.

**6. Repairs need labour**
- `repair` now queues a repair job that needs labour-hours from occupants. The module stays failed until the job is finished.
- M3 adds the spare-part requirement.

**7. Alarms**
- Low oxygen, high carbon dioxide, low pressure and low water, each with hysteresis like the existing overheat and brownout states.

**8. The coolant-pump scenario**
- A small grid scenario whose pump fails on a seeded tick, used by the acceptance test below.

### Acceptance tests (from the spec)
- [ ] Run the coolant-pump scenario: the pump fails, and modules overheat and shut down in later ticks. Clicking any failed module in the debug view lists the chain of causes back to the pump, with tick numbers.
- [ ] Run a station with 4 occupants and life support switched off: oxygen falls and carbon dioxide rises until an alarm event is logged.
- [ ] Switch life support on with the loop closed: oxygen and carbon dioxide hold steady for 30 simulated days with no oxygen or water delivered.

### Additional tests to write
- [ ] Every non-root event in a long random run has a cause that exists and comes earlier. No chain loops or dangles.
- [ ] With the failure multiplier at 0, a 30-day run has no failures. The same seed with failures on gives identical failures across two runs.
- [ ] Repair takes at least the required labour-hours; with no occupants, nothing gets repaired.
- [ ] Conservation (all quantities) still holds with occupants and life support running.

### Reject condition checked here
- **R1:** a failure spreads and neither the debug view nor the event log shows why. Run several random-failure seeds and try to find an effect without a traceable cause.

---

## M3 — Economy and the bootstrap milestone (session 3)

**Goal:** a station has to pay its way, and a scripted operator can grow one from a starter kit to self-sustaining. Its choices about spares and resupply decide whether it succeeds.

### Deliverables

**1. Company and money**
- Each company has cash, as whole currency units.
- Every cost and income is an entry in a money ledger, so money is conserved like everything else: cash = start + income − costs.

**2. Contracts (the only income)**
- A seeded contract generator offers timed contracts: research (lab labour-hours), manufacturing (factory output) and hosting (occupant-days). Each has a payout, a deadline and a penalty.
- Commands to accept or decline contracts.
- Progress comes from modules doing the work. Completing a contract before its deadline pays out; missing the deadline applies the penalty.

**3. Launches**
- Commands to order a launch with a cargo list: modules, spares, food, water, gases.
- Each launch has a cost, a lead time and a cargo mass limit.
- Cargo arrives at the station when the lead time runs out. Modules arrive as stock, waiting to be placed.

**4. Building costs**
- `place` now requires the module to be in stock (delivered by launch) and labour-hours to install.

**5. Spare parts**
- Each module type uses a spare kind. Repair now needs a matching spare in stock as well as labour.

**6. Frame space**
- Decide whether grid space can be bought (for example by buying a truss to extend the grid). The spec leaves this to this session.

**7. Self-sustaining check**
- Self-sustaining means 30 consecutive simulated days with no oxygen or water delivered, and contract income at least equal to all costs over the same period.
- Food is still launched and counts as a cost.
- The state records the first tick at which the condition is met.

**8. Scripted operators**
- An operator interface: each tick, the operator reads the state and returns commands (the same command type players use).
- **Baseline operator:** a sensible rule-based strategy that orders life support early, keeps spares in stock and takes contracts it can finish.
- **Naive operator:** the same, but it never stocks spares.

**9. `npm run bootstrap`**
- Runs both operators over seeds 1–20, headless and as fast as possible.
- Prints, for each seed, the month self-sustaining was reached (or "failed"), plus summary counts.

**10. Balancing pass**
- Tune contract payouts, launch costs, failure rates and the starter kit until the acceptance numbers hold for the right reasons.

### Acceptance tests (from the spec)
- [ ] Run the economy scenario: completing a contract before its deadline raises cash by the stated payout, and missing it applies the stated penalty.
- [ ] An ordered launch arrives after its lead time carrying no more than its cargo limit.
- [ ] A failed part is repaired only when a matching spare is in stock and labour-hours are available.
- [ ] `npm run bootstrap` over seeds 1–20: the baseline operator reaches self-sustaining within 12 simulated months on at least 15 seeds, and the report prints the month reached for each.
- [ ] The naive operator, which stocks no spares, fails on at least 15 of the same seeds.

### Additional tests to write
- [ ] Money conservation over a full bootstrap run: difference exactly 0.
- [ ] An operator's commands are recorded in exactly the format a player's would be, and replaying them gives the same result.
- [ ] A launch ordered with cargo over the limit is rejected with an event, not silently trimmed.

### Reject condition checked here
- **R2:** the baseline operator always bootstraps or never can, so spares and resupply choices don't matter. The baseline-versus-naive comparison is the test. Also try a "do nothing" operator, which should fail, and a "perfect information" operator, which should succeed faster.

### Risks
- Balancing may take longer than one session.
- At the default pace, a 12-month bootstrap is about 86 real minutes. If that feels slow for players, change the pace or the target in `config.json` and the spec, not in code.

---

## M4 — Replay, hashing and the tick budget (session 4)

**Goal:** any run can be reproduced exactly from its seed and commands, and the full-size world fits the tick budget.

### Deliverables

**1. Run recording**
- The server (and `npm run bootstrap`) writes each run to `runs/`: the config `sim` section, the seed, the content hash, and every command with its tick.
- A checkpoint hash is stored every N ticks.

**2. `npm run replay <run>`**
- Rebuilds the state from the recording, re-applies the commands and compares each checkpoint hash.
- Reports "identical", or the first tick where the hashes diverge.

**3. Divergence detail**
- At the first mismatch, report which part of the state differs (which module, which quantity), not just that the hashes differ.

**4. `npm run bench`**
- Builds the benchmark world: 5 companies × 20 stations × 100 modules (10,000 modules) and 500 occupants.
- Runs it headless and reports mean, 95th-percentile, 99th-percentile and maximum tick time.

**5. Optimisation**, measured before and after each step:
- precompute per-link constants (capacities and effective conductances) when the layout changes, instead of every sub-step
- flat typed arrays for the hot loop, kept in step with the state objects
- avoid object allocation inside sub-steps
- only if still over budget: stations on worker threads, since stations don't interact physically

**6. Hash cost**
- Hashing the whole state must not break the budget at `hashEveryTicks`. Hash per station and combine the results, or hash less often, if needed.

### Acceptance tests (from the spec)
- [ ] `npm run replay` on a recorded 12-month bootstrap run, twice: both runs print the same hash at every checkpoint.
- [ ] Change one command in the recording: the hash differs from that tick onward.
- [ ] `npm run bench` on this machine: 99th-percentile tick time under 50 ms, against a 100 ms tick.

### Nice-to-haves (spec), built only if every must-have passes
- Developer-only pause and single-step controls.
- History charts for each module's levels.
- Export of a run's monthly figures to a CSV file.
- Snapshot files so long runs can be resumed partway.

### Risks
- The naive estimate today is about 70 ms per tick at world scale, so optimisation is required, not optional.
- Typed arrays and the state objects must never disagree. The existing determinism and conservation tests are the guard.

---

## Later milestones (outside the current spec)

These come from the original brief. Each needs its own short spec and grilling before it starts, and the order may change.

### L1 — Rule-based crew
Replace the headcount with individual people.
- Each person has needs (sleep, food, hygiene, morale) and a task queue.
- A job picker chooses work (repairs, contract work, installation) by fixed priorities with tie-breaks by id.
- People walk between modules along the grid, taking time in transit, so layout affects how quickly repairs happen.
- Everything stays deterministic: no randomness outside the seeded generator, and fixed iteration order.
- Target from the brief: hundreds of crew within the tick budget.

### L2 — Rival companies
Several companies share one world and compete for the same contracts and launch slots.
- Rivals are scripted operators sending the same command stream a player does.
- Decide whether prices or contract supply respond to competition.

### L3 — Expansion
Companies grow past one station, up to 20 each, as in the M4 benchmark. This needs decisions on:
- whether stations can transfer resources, crew or cash between themselves
- how one company's attention is split across many stations in the debug view and later the real UI

### L4 — Scenario language and winnability solver
- A data format for scenarios: grid size, starter kit, contracts, goals, events.
- A solver that runs many seeded simulations headless to show a scenario can be won, and how hard it is.
- This may need worker threads or a faster port of the hot loop.

### L5 — Web multiplayer
- Up to 10 players per fixed-pace match, each in a browser, connected to one authoritative server.
- Lobby, joining, reconnecting mid-match, and per-company views and permissions.
- Hosting, and matches that fit in 2–4 hours.

### L6 — Graphics, sound and release
- A real game client: grid building, station visuals, readable overlays for each network, and sound.
- Onboarding and a tutorial scenario.
- The release itself.

---

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-15 | The goal is a game to release | Owner's answer when the project was first planned |
| 2026-12-15 | TypeScript on Node 22 throughout | One language from simulation to browser; server-only authority means results never have to match bit-for-bit across machines |
| 2026-12-15 | The simulation runs only on the server | Cheating is hard, and replays only need to match on the same build |
| 2026-12-15 | Physical-style flows, not bucket accounting | Richer failures (leaks, overheating), kept exact with integer amounts |
| 2026-12-15 | Fixed-pace matches with no pause, 2–4 hours each | Simplest for multiplayer fairness |
| 2026-12-15 | A browser debug view from day one | Proves the server-to-browser path early |
| 2026-12-15 | Real-world units, original content | Grounded numbers; nothing copied from Earth Orbit Stations |
| 2026-12-15 | Claude writes the code, the owner directs | The stack is chosen for fit, not familiarity |
| 2026-12-15 | Headcount occupants until L1 | Life support works without delaying the bootstrap for individual crew |
| 2026-12-15 | Contracts are the only income | Gives operators clear goals and deadlines |
| 2026-12-15 | Reject if: unexplainable cascades, or a bootstrap that is trivial or impossible | Owner's send-back conditions |
| 2026-12-15 | Time per tick and other tunables live in `config.json` | Owner's request; the physics sub-step keeps behaviour independent of tick length |
| 2026-12-15 | Grid layout, option B: a shared side connects every network | Keeps the EOS-style fitting puzzle without conduit routing |
| 2026-12-15 | Solar wings and radiators need an open side | Makes placement matter |
| 2026-12-15 | One npm package, no workspaces | The project drive (exFAT) cannot hold the folder links workspaces need |

## Open questions

| Question | Decide by | Current default |
|---|---|---|
| Hatches: can a side be sealed against air only? | M1 | Yes, proposed |
| One temperature per module, or separate air and structure temperatures? | M1 | One |
| Can grid space be bought? | M3 | Undecided |
| Pace and bootstrap target if 86 real minutes feels too slow | M3 | 10 ticks/s, 12 months |
| Should a failed radiator freeze, or be kept warm by heaters? | M2 | No freeze model |
| Larger module footprints than one cell | After M4 | One cell |
