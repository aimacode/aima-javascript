# aima-javascript [![tests](https://github.com/aimacode/aima-javascript/actions/workflows/tests.yml/badge.svg)](https://github.com/aimacode/aima-javascript/actions/workflows/tests.yml) [![license](https://img.shields.io/github/license/aimacode/aima-javascript)](LICENSE)

Visualizations of concepts from the book *[Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu)*, and JavaScript code for its algorithms. Unlike aima-python, aima-java, and other sibling projects, this project is primarily about the visualizations and secondarily about the code.

## Installation

The code of the algorithms is the library in [`aima/`](aima): plain ES modules with no dependencies, tested with the test runner of Node 22.

```bash
git clone --recurse-submodules https://github.com/aimacode/aima-javascript.git
cd aima-javascript
npm test              # run the tests of the library
```

Each module can then be imported directly, e.g., `import { astarSearch } from './aima/search.js'`.

## Index of algorithms

One row per algorithm, in the order of the book, with the same rows in every [aimacode](https://github.com/aimacode) repository. Figure is the figure of the 4th edition, or "(3e)" after the figure of an algorithm whose pseudocode is only in the 3rd edition; § gives the section of the 4th edition for an algorithm described in the text, and — marks an algorithm that is not in the book. The names link to the pseudocode in [aima-pseudocode](https://github.com/aimacode/aima-pseudocode).

| Figure | Name (in 4th edition) | Code | Tests |
|:------:|:----------------------|:-----|:------|
| 2.7 | [TABLE-DRIVEN-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Table-Driven-Agent.md) | [`TableDrivenAgentProgram`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| 2.8 | [REFLEX-VACUUM-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Reflex-Vacuum-Agent.md) | [`ReflexVacuumAgent`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| 2.10 | [SIMPLE-REFLEX-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Simple-Reflex-Agent.md) | [`SimpleReflexAgentProgram`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| 2.12 | [MODEL-BASED-REFLEX-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Model-Based-Reflex-Agent.md) | [`ModelBasedReflexAgentProgram`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2.1 | Table-Driven-Vacuum-Agent | [`TableDrivenVacuumAgent`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2.4.2 | Random-Agent-Program | [`RandomAgentProgram`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2.4.2 | Random-Vacuum-Agent | [`RandomVacuumAgent`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2.4.3 | Model-Based-Vacuum-Agent | [`ModelBasedVacuumAgent`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| — | Environment-Simulator | [`Environment.run`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| 3.7 | [BEST-FIRST-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Tree-Search-and-Graph-Search.md) | [`bestFirstGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.9 | [BREADTH-FIRST-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Breadth-First-Search.md) | [`breadthFirstGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.9 | [UNIFORM-COST-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Uniform-Cost-Search.md) | [`uniformCostSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.12 | [DEPTH-LIMITED-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Depth-Limited-Search.md) | [`depthLimitedSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.12 | [ITERATIVE-DEEPENING-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Iterative-Deepening-Search.md) | [`iterativeDeepeningSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.14 | [BIBF-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/BiBF-Search.md) | [`bidirectionalSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.22 | [RECURSIVE-BEST-FIRST-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Recursive-Best-First-Search.md) | [`recursiveBestFirstSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.1 (3e) | [SIMPLE-PROBLEM-SOLVING-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Simple-Problem-Solving-Agent.md) | [`SimpleProblemSolvingAgentProgram`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.7 (3e) | [TREE-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Tree-Search-and-Graph-Search.md) | [`breadthFirstTreeSearch`](aima/search.js), [`depthFirstTreeSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 3.7 (3e) | [GRAPH-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Tree-Search-and-Graph-Search.md) | [`breadthFirstGraphSearch`](aima/search.js), [`depthFirstGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.1 | Romania | [`romaniaMap`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.2.1 | Eight-Puzzle | [`EightPuzzle`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.2.1 | N-Queens-Problem | [`NQueensProblem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.2.2 | Traveling-Salesman-Problem | [`TravelingSalesman`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.4.3 | Depth-First-Search | [`depthFirstGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.4.5 | Bidirectional-Search | [`bidirectionalBreadthFirstSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.5.1 | Greedy-Best-First-Search | [`greedyBestFirstGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.5.2 | A\*-Search | [`astarSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.5.5 | [SMA\*](https://github.com/aimacode/aima-pseudocode/blob/master/md/SMA-Star.md) | [`smaStarSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3.5.5 | Iterative-Deepening-A\*-Search | [`iterativeDeepeningAstarSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| — | Pour-Problem | [`PourProblem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| — | Grid-Problem | [`GridProblem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.2 | [HILL-CLIMBING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Hill-Climbing.md) | [`hillClimbing`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.4 | [SIMULATED-ANNEALING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Simulated-Annealing.md) | [`simulatedAnnealing`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.7 | [GENETIC-ALGORITHM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Genetic-Algorithm.md) | [`geneticAlgorithm`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.10 | [AND-OR-GRAPH-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/And-Or-Graph-Search.md) | [`andOrGraphSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.20 | [ONLINE-DFS-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Online-DFS-Agent.md) | [`OnlineDFSAgent`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 4.23 | [LRTA\*-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/LRTAStar-Agent.md) | [`LRTAStarAgent`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.1.1 | Stochastic-Hill-Climbing | [`stochasticHillClimbing`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.1.1 | First-Choice-Hill-Climbing | [`firstChoiceHillClimbing`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.1.1 | Random-Restart-Hill-Climbing | [`randomRestartHillClimbing`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.1.3 | Local-Beam-Search | [`localBeamSearch`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.3.1 | Erratic-Vacuum-World | [`vacuumWorld`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.5.1 | Online-Search-Problem | [`OnlineSearchProblem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §4.5.3 | One-Dimensional-State-Space | [`oneDimStateSpace`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| — | Peak-Finding-Problem | [`PeakFindingProblem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| 5.3 | [MINIMAX-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Minimax-Decision.md) | [`minmaxDecision`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| 5.7 | [ALPHA-BETA-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Alpha-Beta-Search.md) | [`alphaBetaSearch`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| 5.11 | [MONTE-CARLO-TREE-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Monte-Carlo-Tree-Search.md) | [`monteCarloTreeSearch`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| §5.3.2 | Alpha-Beta-Cutoff-Search | [`alphaBetaCutoffSearch`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| §5.3.2 | Iterative-Deepening-Alpha-Beta | [`iterativeDeepeningAlphaBetaSearch`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| §5.5 | Expectiminimax | [`expectMinmax`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| — | Random-Player | [`randomPlayer`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| — | Play-Game | [`Game.playGame`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| — | Tic-Tac-Toe | [`TicTacToe`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| 6.3 | [AC-3](https://github.com/aimacode/aima-pseudocode/blob/master/md/AC-3.md) | [`AC3`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| 6.5 | [BACKTRACKING-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Backtracking-Search.md) | [`backtrackingSearch`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| 6.9 | [MIN-CONFLICTS](https://github.com/aimacode/aima-pseudocode/blob/master/md/Min-Conflicts.md) | [`minConflicts`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| 6.11 | [TREE-CSP-SOLVER](https://github.com/aimacode/aima-pseudocode/blob/master/md/Tree-CSP-Solver.md) | [`treeCspSolver`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.1.1 | Map-Coloring-CSP | [`MapColoringCSP`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.1.3 | Cryptarithmetic | [`twoTwoFour`](aima/csp.js), [`sendMoreMoney`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.2.6 | Sudoku | [`Sudoku`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.3.1 | Variable-And-Value-Ordering | [`mrv`](aima/csp.js), [`lcv`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.3.2 | Forward-Checking | [`forwardChecking`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.3.2 | Maintaining-Arc-Consistency | [`mac`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6.4 | N-Queens-CSP | [`NQueensCSP`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §6 | Zebra | [`Zebra`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | AC-3b | [`AC3b`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | AC-4 | [`AC4`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | Arc-Heuristics | [`noArcHeuristic`](aima/csp.js), [`domJUp`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | N-ary-CSP | [`NaryCSP`](aima/csp.js), [`Constraint`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | GAC-Domain-Splitting | [`ACSolver`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | AC-Search-Solver | [`ACSearchSolver`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | GAC-Heuristics | [`noHeuristic`](aima/csp.js), [`satUp`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | Crossword | [`Crossword`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| — | Kakuro | [`Kakuro`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| 7.1 | [KB-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/KB-Agent.md) | [`KBAgentProgram`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.10 | [TT-ENTAILS](https://github.com/aimacode/aima-pseudocode/blob/master/md/TT-Entails.md) | [`ttEntails`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.13 | [PL-RESOLUTION](https://github.com/aimacode/aima-pseudocode/blob/master/md/PL-Resolution.md) | [`plResolution`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.15 | [PL-FC-ENTAILS?](https://github.com/aimacode/aima-pseudocode/blob/master/md/PL-FC-Entails.md) | [`plFcEntails`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.17 | [DPLL-SATISFIABLE?](https://github.com/aimacode/aima-pseudocode/blob/master/md/DPLL-Satisfiable.md) | [`dpllSatisfiable`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.18 | [WALKSAT](https://github.com/aimacode/aima-pseudocode/blob/master/md/WalkSAT.md) | [`WalkSAT`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.20 | [HYBRID-WUMPUS-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Hybrid-Wumpus-Agent.md) | [`HybridWumpusAgent`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 7.22 | [SATPLAN](https://github.com/aimacode/aima-pseudocode/blob/master/md/SATPlan.md) | [`satPlan`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §7.5.2 | Convert-to-CNF | [`toCnf`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| — | DPLL-Branching-Heuristics | [`moms`](aima/logic.js), [`momsf`](aima/logic.js), [`posit`](aima/logic.js), [`zm`](aima/logic.js), [`dlis`](aima/logic.js), [`dlcs`](aima/logic.js), [`jw`](aima/logic.js), [`jw2`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| — | CDCL | [`cdclSatisfiable`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| — | Restart-Strategies | [`noRestart`](aima/logic.js), [`luby`](aima/logic.js), [`glucose`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| — | Map-Coloring-SAT | [`MapColoringSAT`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 9.1 | [UNIFY](https://github.com/aimacode/aima-pseudocode/blob/master/md/Unify.md) | [`unify`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 9.3 | [FOL-FC-ASK](https://github.com/aimacode/aima-pseudocode/blob/master/md/FOL-FC-Ask.md) | [`folFcAsk`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 9.6 | [FOL-BC-ASK](https://github.com/aimacode/aima-pseudocode/blob/master/md/FOL-BC-Ask.md) | [`folBcAsk`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 9.8 | [APPEND](https://github.com/aimacode/aima-pseudocode/blob/master/md/Append.md) | [`append`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.1 | Subst | [`subst`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.5.1 | Convert-to-CNF-FOL | [`folToCnf`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.5.2 | FOL-Resolution | [`folResolution`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.5.5 | Demodulation | [`demodulate`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.5.5 | Paramodulation | [`paramodulate`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §9.5.6 | Subsumption | [`subsumes`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| — | Unify-MM | [`unifyMm`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| 11.1 | [AIR-CARGO-TRANSPORT-PROBLEM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Air-Cargo-Transport-Problem.md) | [`airCargo`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.2 | [SPARE-TIRE-PROBLEM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Spare-Tire-Problem.md) | [`spareTire`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.4 | [BLOCKS-WORLD](https://github.com/aimacode/aima-pseudocode/blob/master/md/Blocks-World.md) | [`blocksWorld`](aima/planning.js), [`threeBlockTower`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.7 | [REFINEMENT-HIGH-LEVEL-ACTIONS](https://github.com/aimacode/aima-pseudocode/blob/master/md/Refinement-High-Level-Actions.md) | [`RealWorldPlanningProblem.refinements`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.8 | [HIERARCHICAL-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Hierarchical-Search.md) | [`RealWorldPlanningProblem.hierarchicalSearch`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.11 | [ANGELIC-SEARCH](https://github.com/aimacode/aima-pseudocode/blob/master/md/Angelic-Search.md) | [`RealWorldPlanningProblem.angelicSearch`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 11.13 | [JOB-SHOP-SCHEDULING-PROBLEM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Job-Shop-Scheduling-Problem.md) | [`jobShopProblem`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 10.7 (3e) | [HAVE-CAKE-AND-EAT-CAKE-TOO-PROBLEM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Have-Cake-And-Eat-Cake-Too.md) | [`haveCakeAndEatCakeToo`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 10.9 (3e) | [GRAPHPLAN](https://github.com/aimacode/aima-pseudocode/blob/master/md/GraphPlan.md) | [`GraphPlan`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11.1.3 | Three-Block-Tower | [`threeBlockTower`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11.2.1 | Forward-State-Space-Search | [`ForwardPlan`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11.2.2 | Backward-State-Space-Search | [`BackwardPlan`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11.2.4 | Partial-Order-Planner | [`PartialOrderPlanner`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11.3 | Planning-Heuristics | [`ForwardPlan.h`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §11 | Planning-Graph | [`Graph`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| — | SATPlan-Planning | [`SATPlan`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| — | CSPlan | [`CSPlan`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| — | Linearize | [`Linearize`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| 12.1 | [DT-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/DT-Agent.md) | [`DTAgentProgram`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §12.3 | Enumerate-Joint-Ask | [`enumerateJointAsk`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.11 | [ENUMERATION-ASK](https://github.com/aimacode/aima-pseudocode/blob/master/md/Enumeration-Ask.md) | [`enumerationAsk`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.13 | [ELIMINATION-ASK](https://github.com/aimacode/aima-pseudocode/blob/master/md/Elimination-Ask.md) | [`eliminationAsk`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.16 | [PRIOR-SAMPLE](https://github.com/aimacode/aima-pseudocode/blob/master/md/Prior-Sample.md) | [`priorSample`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.17 | [REJECTION-SAMPLING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Rejection-Sampling.md) | [`rejectionSampling`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.18 | [LIKELIHOOD-WEIGHTING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Likelihood-Weighting.md) | [`likelihoodWeighting`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 13.20 | [GIBBS-ASK](https://github.com/aimacode/aima-pseudocode/blob/master/md/Gibbs-Ask.md) | [`gibbsAsk`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §13.2.3 | Hybrid-Bayesian-Network | [`ContinuousBayesNode`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| — | Read-BIF | [`readBif`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 14.4 | [FORWARD-BACKWARD](https://github.com/aimacode/aima-pseudocode/blob/master/md/Forward-Backward.md) | [`forwardBackward`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 14.6 | [FIXED-LAG-SMOOTHING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Fixed-Lag-Smoothing.md) | [`fixedLagSmoothing`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 14.17 | [PARTICLE-FILTERING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Particle-Filtering.md) | [`particleFiltering`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §14.2.3 | Viterbi | [`viterbi`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §14.4 | Kalman-Filter | [`kalmanFilter`](aima/probability.js), [`KalmanFilter`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §14.5.3 | DBN-Unrolling | [`DynamicBayesNet.unroll`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 15.5 | [OUPM](https://github.com/aimacode/aima-pseudocode/blob/master/md/oupm.md) | [`generateCitationWorld`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 15.6 | [NET-VISA](https://github.com/aimacode/aima-pseudocode/blob/master/md/net-visa.md) | [`generateSeismicWorld`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 15.9 | [RADAR](https://github.com/aimacode/aima-pseudocode/blob/master/md/radar.md) | [`generateRadarWorld`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 15.11 | [GENERATE-IMAGE](https://github.com/aimacode/aima-pseudocode/blob/master/md/generate-image.md) | [`generateImage`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 15.15 | [GENERATE-MARKOV-LETTERS](https://github.com/aimacode/aima-pseudocode/blob/master/md/generate-markov-letters.md) | [`generateMarkovLetters`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 16.9 | [INFORMATION-GATHERING-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Information-Gathering-Agent.md) | [`InformationGatheringAgent`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §16.5 | Decision-Network | [`DecisionNetwork`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| 17.6 | [VALUE-ITERATION](https://github.com/aimacode/aima-pseudocode/blob/master/md/Value-Iteration.md) | [`valueIteration`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| 17.9 | [POLICY-ITERATION](https://github.com/aimacode/aima-pseudocode/blob/master/md/Policy-Iteration.md) | [`policyIteration`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| 17.16 | [POMDP-VALUE-ITERATION](https://github.com/aimacode/aima-pseudocode/blob/master/md/POMDP-Value-Iteration.md) | [`pomdpValueIteration`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| §17.1 | Sequential-Decision-Environment | [`sequentialDecisionEnvironment`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| §17.2.2 | Policy-Evaluation | [`policyEvaluation`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| §17.5.2 | Dynamic-Decision-Network | [`pomdpLookahead`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| 18.1 | [DOUBLES-TENNIS-PROBLEM](https://github.com/aimacode/aima-pseudocode/blob/master/md/Doubles-Tennis-Problem.md) | [`doubleTennisProblem`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §18.2.1 | Dominant-Strategy | [`dominantStrategy`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.2.1 | Iterated-Dominance | [`iteratedDominance`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.2.1 | Pure-Nash-Equilibria | [`pureNashEquilibria`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.2.1 | Zero-Sum-Game | [`solveZeroSumGame`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.3.2 | Shapley-Value | [`shapleyValue`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.3.2 | Core | [`isInCore`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.4.1 | Contract-Net-Protocol | [`contractNet`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.4.2 | Vickrey-Auction | [`vickreyAuction`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.4.3 | Voting | [`pluralityWinner`](aima/game_theory.js), [`bordaWinner`](aima/game_theory.js), [`condorcetWinner`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| §18.4.4 | Alternating-Offers-Bargaining | [`alternatingOffersBargaining`](aima/game_theory.js) | [`game_theory.test.js`](aima/test/game_theory.test.js) |
| 19.5 | [LEARN-DECISION-TREE](https://github.com/aimacode/aima-pseudocode/blob/master/md/Decision-Tree-Learning.md) | [`DecisionTreeLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.8 | [MODEL-SELECTION](https://github.com/aimacode/aima-pseudocode/blob/master/md/Model-Selection.md) | [`crossValidationWrapper`](aima/learning.js), [`crossValidation`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.11 | [DECISION-LIST-LEARNING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Decision-List-Learning.md) | [`DecisionListLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.25 | [ADABOOST](https://github.com/aimacode/aima-pseudocode/blob/master/md/AdaBoost.md) | [`adaBoost`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.2 (3e) | [CURRENT-BEST-LEARNING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Current-Best-Learning.md) | [`currentBestLearning`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.3 (3e) | [VERSION-SPACE-LEARNING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Version-Space-Learning.md) | [`versionSpaceLearning`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.8 (3e) | [MINIMAL-CONSISTENT-DET](https://github.com/aimacode/aima-pseudocode/blob/master/md/Minimal-Consistent-Det.md) | [`minimalConsistentDet`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 19.12 (3e) | [FOIL](https://github.com/aimacode/aima-pseudocode/blob/master/md/Foil.md) | [`FOILContainer`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.2.1 | Restaurant-Data | [`RestaurantDataSet`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.6.1 | Linear-Regression | [`LinearLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.6.4 | Perceptron-Learning | [`PerceptronLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.6.5 | Logistic-Regression | [`LogisticLinearLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.7.1 | K-Nearest-Neighbors | [`NearestNeighborLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.7.5 | Support-Vector-Machine | [`SVC`](aima/learning.js), [`MultiClassLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.8 | Ensemble-Learning | [`EnsembleLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.8.2 | [Random-Forest](https://github.com/aimacode/aima-pseudocode/blob/master/md/Random-Forest.md) | [`RandomForest`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19.8.6 | Weighted-Majority | [`weightedMajority`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §19 | Learning-Curve | [`learningCurve`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| — | Support-Vector-Regression | [`SVR`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| — | Weighted-Replicate | [`weightedReplicate`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §20.2.2 | Naive-Bayes | [`NaiveBayesLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §20.3.1 | EM-Gaussian-Mixture | [`gaussianMixtureEM`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §20.3.2 | EM-Bayes-Net-Hidden-Variable | [`naiveBayesEM`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §20.3.3 | Baum-Welch | [`baumWelch`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| — | Gaussian-Naive-Bayes | [`NaiveBayesContinuous`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| 18.24 (3e) | [BACK-PROP-LEARNING](https://github.com/aimacode/aima-pseudocode/blob/master/md/Back-Prop-Learning.md) | [`BackPropagationLearner`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §21.1 | Dense-Network | [`NeuralNetworkLearner`](aima/deep_learning.js), [`DenseLayer`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| §21.3 | Convolution-Pooling-Batch-Normalization | [`ConvLayer1D`](aima/deep_learning.js), [`MaxPoolingLayer1D`](aima/deep_learning.js), [`BatchNormalizationLayer`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| §21.4 | Stochastic-Gradient-Descent | [`stochasticGradientDescent`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| §21.4 | [Adam-Optimizer](https://github.com/aimacode/aima-pseudocode/blob/master/md/Adam-Optimizer.md) | [`adam`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| §21.6 | Recurrent-Neural-Network | [`SimpleRNNLearner`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| §21.7.1 | Autoencoder | [`AutoencoderLearner`](aima/deep_learning.js) | [`deep_learning.test.js`](aima/test/deep_learning.test.js) |
| 22.2 | [PASSIVE-ADP-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Passive-ADP-Agent.md) | [`PassiveADPAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| 22.4 | [PASSIVE-TD-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Passive-TD-Agent.md) | [`PassiveTDAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| 22.8 | [Q-LEARNING-AGENT](https://github.com/aimacode/aima-pseudocode/blob/master/md/Q-Learning-Agent.md) | [`QLearningAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| §22.2.1 | Direct-Utility-Estimation | [`PassiveDUEAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| §22.3.1 | Exploratory-ADP-Agent | [`ExploratoryADPAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| §22.3.3 | SARSA-Agent | [`SARSALearningAgent`](aima/reinforcement_learning.js) | [`reinforcement_learning.test.js`](aima/test/reinforcement_learning.test.js) |
| 23.5 | [CYK-PARSE](https://github.com/aimacode/aima-pseudocode/blob/master/md/CYK-Parse.md) | [`CYKParse`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| 23.8 | [SENTENCE-TREE](https://github.com/aimacode/aima-pseudocode/blob/master/md/Sentence-Tree.md) | [`sentenceTree`](aima/nlp.js), [`parseTreebank`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| 22.1 (3e) | [HITS](https://github.com/aimacode/aima-pseudocode/blob/master/md/Hits.md) | [`HITS`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23.1 | Viterbi-Segmentation | [`viterbiSegment`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23.1.2 | N-Gram-Models | [`NgramWordModel`](aima/nlp.js), [`UnigramWordModel`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23.1.3 | N-Gram-Char-Model | [`NgramCharModel`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23.3 | Chart-Parse | [`Chart`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23.3 | Parsing-As-Search | [`astarSearchParsing`](aima/nlp.js), [`beamSearchParsing`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23 | IR-System | [`IRSystem`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| — | Shift-Decoder | [`ShiftDecoder`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| — | Permutation-Decoder | [`PermutationDecoder`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §25.3.1 | Edge-Detection | [`gradientEdgeDetector`](aima/perception.js), [`gaussianDerivativeEdgeDetector`](aima/perception.js), [`laplacianEdgeDetector`](aima/perception.js) | [`perception.test.js`](aima/test/perception.test.js) |
| §25.3.3 | Optical-Flow | [`sumSquaredDifference`](aima/perception.js) | [`perception.test.js`](aima/test/perception.test.js) |
| §25.3.4 | Segmentation | [`probabilityContourDetection`](aima/perception.js), [`groupContourDetection`](aima/perception.js), [`imageToGraph`](aima/perception.js) | [`perception.test.js`](aima/test/perception.test.js) |
| §25.5 | ROI-Pooling | [`poolRois`](aima/perception.js) | [`perception.test.js`](aima/test/perception.test.js) |
| §25 | Histogram-Of-Oriented-Gradients | [`hog`](aima/perception.js) | [`perception.test.js`](aima/test/perception.test.js) |
| 26.6 | [MONTE-CARLO-LOCALIZATION](https://github.com/aimacode/aima-pseudocode/blob/master/md/Monte-Carlo-Localization.md) | [`monteCarloLocalization`](aima/robotics.js) | [`robotics.test.js`](aima/test/robotics.test.js) |
| 29.1 (3e) | [POWERS-OF-2](https://github.com/aimacode/aima-pseudocode/blob/master/md/Powers-Of-2.md) | [`powersOf2`](aima/robotics.js) | [`robotics.test.js`](aima/test/robotics.test.js) |

### Data structures

| Figure | Name (in 4th edition) | Code | Tests |
|:------:|:----------------------|:-----|:------|
| §2 | Agent | [`Agent`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2 | Environment | [`Environment`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2 | XY-Environment | [`XYEnvironment`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §2 | Vacuum-World | [`TrivialVacuumEnvironment`](aima/agents.js), [`VacuumEnvironment`](aima/agents.js) | [`agents.test.js`](aima/test/agents.test.js) |
| §3 | Problem | [`Problem`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3 | Node | [`Node`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §3 | Queue | [`KeyedPriorityQueue`](aima/search.js) | [`search.test.js`](aima/test/search.test.js) |
| §5 | Stochastic-Game | [`StochasticGame`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| §5 | Game | [`Game`](aima/games.js) | [`games.test.js`](aima/test/games.test.js) |
| §6 | CSP | [`CSP`](aima/csp.js) | [`csp.test.js`](aima/test/csp.test.js) |
| §7 | Wumpus-World | [`WumpusEnvironment`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §7 | KB | [`KB`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §7 | Propositional-Logic-Sentence | [`Expr`](aima/logic.js) | [`logic.test.js`](aima/test/logic.test.js) |
| §11 | Planning-Problem | [`PlanningProblem`](aima/planning.js) | [`planning.test.js`](aima/test/planning.test.js) |
| §12 | Probability-Distribution | [`ProbDist`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §13 | Bayesian-Network | [`BayesNet`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §14 | Hidden-Markov-Model | [`HiddenMarkovModel`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §14 | Dynamic-Bayesian-Network | [`DynamicBayesNet`](aima/probability.js) | [`probability.test.js`](aima/test/probability.test.js) |
| §17 | Markov-Decision-Process | [`MDP`](aima/mdp.js) | [`mdp.test.js`](aima/test/mdp.test.js) |
| §19 | Data-Set | [`DataSet`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §20 | Counting-Probability-Distribution | [`CountingProbDist`](aima/learning.js) | [`learning.test.js`](aima/test/learning.test.js) |
| §23 | Grammar | [`Grammar`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |
| §23 | Probabilistic-Grammar | [`ProbGrammar`](aima/nlp.js) | [`nlp.test.js`](aima/test/nlp.test.js) |

## Visualizations

The visualizations are on the [project site](https://aimacode.github.io/aima-javascript/), one page per chapter; their code is in the folders of the chapters.

Some Javascript visualizations that I admire, and would like to see similar kinds of things here:
- [Red Blob Games: A* Tutorial](https://www.redblobgames.com/pathfinding/a-star/introduction.html)
- [Qiao Search Demo](https://qiao.github.io/PathFinding.js/visual/)
- [Nicky Case: Simulating the World](https://ncase.me/simulating/)
- [Rafael Matsunaga: Genetic Car Thingy](https://rednuht.org/genetic_cars_2/)
- [Lee Yiyuan: 2048 Bot](https://leeyiyuan.github.io/2048ai/)

## Contributing

Every pull request to the library must pass `npm test` (the CI runs it on Node 22); open one pull request per change.
The visualizations have their own guide in [the wiki](https://github.com/aimacode/aima-javascript/wiki/How-to-Contribute), and [CONTRIBUTING.md](CONTRIBUTING.md) sums up both.

## Authors

In order of the lines they wrote in the current files: [Donato Meoli](https://github.com/dmeoli), [Rishav Agarwal](https://github.com/Rishav159), [regalhotpocket](https://github.com/regalhotpocket), [Jason Maa](https://github.com/jasmaa), Alireza Alidousti, [Peter Norvig](https://github.com/norvig), [Alex](https://github.com/nervgh), [Amit Patel](https://github.com/redblobgames), [Ghost---Shadow](https://github.com/Ghost---Shadow), Prakamya Mishra; see also [all the contributors](https://github.com/aimacode/aima-javascript/graphs/contributors).

## Other aimacode projects

[`aima-python`](https://github.com/aimacode/aima-python) · [`aima-java`](https://github.com/aimacode/aima-java) · [`aima-csharp`](https://github.com/aimacode/aima-csharp) · [`aima-scala`](https://github.com/aimacode/aima-scala) · [`aima-julia`](https://github.com/aimacode/aima-julia) · [`aima-lisp`](https://github.com/aimacode/aima-lisp) · [`aima-pseudocode`](https://github.com/aimacode/aima-pseudocode) · [`aima-exercises`](https://github.com/aimacode/aima-exercises) · [`aima-data`](https://github.com/aimacode/aima-data) · [`aima-glossary`](https://github.com/aimacode/aima-glossary)
