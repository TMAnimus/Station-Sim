**What is the project, why are you excited about it, and what makes it interesting?**

I want to build a deterministic real-time simulation engine for running space stations, inspired by Earth Orbit Stations (1987). A company starts with one small station. Each station is a graph of about 100 modules whose power, heat, air and water networks are solved every tick, with cascading failures, spare parts and resupply launches. Crew are rule-based entities with needs, task queues and a job picker, walking the module graph. The key milestone is bootstrapping the first station until it is self-sustaining, meaning closed-loop life support and financial break-even. After that, companies grow to many stations and compete; rival companies are scripted operators sending the same command stream as a player. The same seed and inputs always replay identically, within a stated tick budget, using fixed tie-breaks and a seeded generator only.



**What does success look like, and how would you split the work into sessions?**

Success: a scripted baseline operator can bootstrap one station to self-sustaining (closed-loop life support plus break-even) in a stated number of simulated months. Replaying the same seed and inputs gives an identical state hash. A conservation check shows nothing is created or lost. The world of several companies with up to 20 stations each, with hundreds of crew, runs within a tick budget. Sessions: 1-2 module graph, network solvers and cascading failures; 3 economy, launches and the bootstrap milestone; 4 replay, hashing and the tick budget. Later: rule-based crew, multi-company rivals as scripted operators, scenario language and winnability solver, web multiplayer and graphics.



**Languages and Stack**

TBD. Best fit for a multiplayer game with a max of 10 players.


