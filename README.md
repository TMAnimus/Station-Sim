# Station Sim

A deterministic, server-run space-station simulation. The plan, scope and acceptance tests are in [spec.json](spec.json), and the milestone-by-milestone build plan is in [MILESTONES.md](MILESTONES.md). The original brief is in [basic_idea.md](basic_idea.md).

## Run it

```
npm install
npm run dev
```

Then open http://127.0.0.1:5173/. Click a module to inspect it; its panel has a Fail or Repair button. Adding `?select=5` to the address opens the page with module 5 selected.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the simulation server and the browser debug view; both restart when files change |
| `npm run start:server` | Starts the server only. Pass a path to use a different config file: `npm run start:server -- other.json` |
| `npm test` | Runs the tests (determinism, conservation, config, station behaviour) |
| `npm run typecheck` | Type-checks everything |

## Layout

- `packages/sim` is the simulation core. It has no dependencies, no wall clock, no `Math.random` and no fractional numbers in its state. `step(state, commands)` advances one tick.
- `packages/server` reads `config.json`, runs ticks at a fixed real-time pace and broadcasts a snapshot after each one over a WebSocket.
- `packages/client` is the debug view. It only displays snapshots and sends commands.

This is one npm package, not a set of workspaces: the project drive is exFAT, which cannot hold the folder links workspaces need.

## config.json

Read once at start-up. An unknown setting, a missing one or an out-of-range value stops the server with a message naming each problem.

### sim (part of the state hash and of any replay)

| Setting | Default | Meaning |
|---|---|---|
| `seed` | 1 | Seed for the simulation's only random generator |
| `scenario` | `starter-station` | Starting layout, defined in `packages/sim/src/scenario.ts` |
| `tickSimSeconds` | 600 | Simulated seconds per tick. Must be a multiple of `physicsStepSeconds` |
| `physicsStepSeconds` | 60 | Simulated seconds per physics sub-step. The networks are solved once per sub-step |
| `orbitPeriodSeconds` | 5520 | Length of one orbit |
| `eclipseSeconds` | 2100 | Part of each orbit spent in shadow, when solar arrays produce nothing |
| `initialTempMilliK` | 293150 | Starting temperature of every module, in thousandths of a kelvin (20 °C) |
| `overheatRestartMarginMilliK` | 10000 | An overheated module restarts once it is this far below its limit |
| `brownoutRestartChargePpm` | 200000 | A browned-out module restarts once its charge is back to this level (parts per million; 200000 = 20%) |
| `powerRelaxPasses` | 4 | Times the power links are swept in each sub-step. More passes bring charge levels closer together and cost more time |

Changing `tickSimSeconds` changes how often commands take effect and snapshots are sent. It does not change the physics, which always advances in `physicsStepSeconds` steps; a test checks that one 600-second tick gives exactly the same result as ten 60-second ticks.

### server (not part of the simulation)

| Setting | Default | Meaning |
|---|---|---|
| `port` | 8787 | WebSocket port, on this computer only |
| `ticksPerSecond` | 10 | Real-time pace. With the defaults, one simulated day takes 14.4 real seconds |
| `hashEveryTicks` | 10 | How often the state hash is computed and shown |
| `maxCatchUpTicks` | 5 | If the server falls behind, it runs at most this many ticks at once and drops the rest of the backlog |
| `eventLogLimit` | 500 | Events kept for viewers that connect later |

### client

| Setting | Default | Meaning |
|---|---|---|
| `port` | 5173 | Port for the debug view |

## How the networks work

Each module holds whole-number amounts of electrical energy and heat, in joules. A link moves energy from the higher level to the lower one (charge level for power, temperature for heat), and never past the point where the two ends would be equal, so the solver stays stable at any step length. Every transfer takes a whole number from one module and gives the same number to another, so energy is conserved exactly. The header of the debug view shows the running check: energy present must equal the starting energy plus sunlight collected minus heat radiated, with a difference of 0.
