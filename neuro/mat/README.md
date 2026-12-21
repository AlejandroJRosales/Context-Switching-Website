# MAT handoff

MAT is a single-file browser simulation of a spiking brain. The long-term aim is intelligence that emerges from adaptive pressure on a biologically organized network, not from scripted rewards.

Part 1 made the code match its write-up and is done. Part 2 moves MAT toward paper 1 (structure). Part 3 moves it toward paper 2 (learning). Neither has been started.

## What to read

| File | Purpose |
|---|---|
| `index.html` | The simulation (Three.js r128, 9 lobes, 500 neurons at default Scale) |
| `mat-check.js` | Headless seeded checks for Part 1 |
| `README.md` | The write-up, matching the current code |
| Paper 1 | Sizemore et al. 2016, Cliques and Cavities in the Human Connectome |
| Paper 2 | Volzhenin et al. 2022, Multilevel development of cognitive abilities in an artificial neural network |

Run the checks before changing anything, and again after each goal.

```
npm install three@0.128.0
node mat-check.js index.html
```

## Working rules

- Work on one goal at a time, and get approval before starting the next.
- Implement only what the goal asks for. Offer extras instead of adding them.
- Keep one source of truth per value. Rename identifiers when their meaning changes.
- New code uses ASCII only, with no colons and no divider lines in comments.
- For a bug fix, write down what result would show failure before running the test.
- Report what was measured separately from what is a guess.
- When the write-up and the code disagree, update the write-up, unless the task is to change the code.
- Do not publish, upload or push anything without permission.

## Current state (Part 1)

Each `simTick()` represents 5 ms and does the following.

1. Deliver `nextTickInput` from the previous tick into `tickInput`.
2. Add camera, microphone, membrane noise and spontaneous input.
3. Leak, integrate into `membranePotential`, and fire at threshold.
4. Queue output spikes into `nextTickInput` of their targets.

| Setting | Value | Where |
|---|---|---|
| Tick length | 5 ms | `MS_PER_TICK` |
| Leak time constant | 20 ms | `MEMBRANE_TAU_MS` |
| Refractory period | 10 ms plus transmitter offset | `REFRACTORY_MS`, `NT_PROFILES` |
| Cross-lobe synapses per source neuron | `crossP` x 12 | `CROSS_FAN_OUT` |
| Thalamus to occipital synapses per source neuron | 20 | `RELAY_FAN_OUT`, `relayTo` |
| Excitatory and inhibitory gain | 0.4 and 2.4 | `NEURON_TYPES.synapticGain` |

Measured at default Scale 5 and Resolution 20, over seeds 11 to 13.

| Measure | Result |
|---|---|
| Resting rate | 0.39 to 0.40 Hz |
| Occipital rate during a stimulus | 12 to 18 Hz |
| Prefrontal rate during a stimulus | 1.9 to 5.1 Hz |
| Left or right stimulus decoded from prefrontal spikes | 90 to 100% (chance is 50%) |
| Same decoding 200 ms after the stimulus | 40 to 57%, about chance |

### Known limits

- The balance is sensitive. Excitatory gain at 1 caused runaway firing. An inhibitory gain of 1.2 let some seeds keep firing after the stimulus. Recheck the balance after any wiring change.
- Firing was stable at every Scale and Resolution tried, but left/right decoding often dropped away from the defaults. A likely cause is `buildReceptiveFields()`, which assigns pixels to neurons in order and mixes image columns.
- At the defaults, each thalamus neuron sees pixels from one image column only.
- Weights are random and fixed. There is no plasticity.
- Dopamine is a weak excitatory transmitter. It does not gate learning.

## Part 2, toward paper 1

### Goal A. Strong and weak pathways

- Replace the per-lobe `crossP` and the special `relayTo` case with one lobe-to-lobe connection table. Each entry is the synapses per source neuron from one lobe to another.
- Allow strong, weak and absent links. The current code forces at least 1 synapse per pair, so that minimum has to go.
- Start by reproducing the current wiring in the table and confirm the checks still pass. Then change entries.
- Decision for Alejandro: which links are strong, weak or absent, and what evidence supports them. Paper 1 does not give a table that maps onto MAT's 9 lobes.
- Update README section 2.1, which says every pair of regions is connected.
- **Done when** the table is the only source of cross-lobe wiring, contains all three kinds of link, and the Part 1 checks pass.

### Goal B. Measure cliques and cavities

- Export neurons (lobe, position) and synapses from a seeded brain. `runInBrain()` in `mat-check.js` can do this.
- Paper 1 uses an undirected graph, so combine both directions of each neuron pair into one edge. Suggested weight is the sum of absolute effective weights.
- Add edges from strongest to weakest and compute persistent homology for 2D and 3D cavities. Record birth, death and lifetime. Paper 1 counts maximal cliques at edge density 0.25, but MAT's neuron graph only reaches about 0.10 (measured on seed 11), so count them at MAT's full density.
- Compare against a 1/distance network built from the same positions and cut to the same edge density.
- Add a second null that shuffles MAT's weights over the same edges. MAT's weights are random, so this shows whether edge order carries any structure.
- Analyze neurons, not lobes. Nine nodes are too few.
- 3D cavities on 500 neurons may be slow. Try Scale 2 (200 neurons) or a lower density limit first.
- **Done when** the counts are repeatable per seed and reported as a spread over several seeds beside both nulls.

### Goal C. Test the hub idea

- Repeat Goal B without the thalamus and brainstem.
- Control: remove the same number of randomly chosen neurons from other lobes.
- **Supports the idea if** removing the hubs reveals more or longer-lived cavities than the random removal does.
- **Counts against it if** the two removals look alike.

### Reading paper 1 carefully

- It measures structure only. Statements about information flow are interpretation.
- The discussion says the cavities are not expected in the null model, but the results say versions of two of the four appear there frequently.
- The full brain has fewer persistent cavities than the null model. More cavities is not automatically more brain-like.

## Part 3, toward paper 2

### Goal D. Learn to see

- Give each thalamus neuron a small image patch, then add oriented edge filters.
- Apply local STDP to the thalamus to occipital synapses, then freeze them.
- **Done when** occipital neurons prefer different shapes, and decoding holds at other Scales and Resolutions.

### Goal E. Learn from reward

- Add an eligibility trace per learning synapse and one shared dopamine level. The weight change follows trace times dopamine relative to its baseline.
- Synapses are stored by source neuron, so learning also needs a list of incoming synapses per neuron.
- Keep each weight's sign fixed and its size bounded.
- Task is delay conditioning. Show the stimulus for 150 ms with the trigger in the last 50 ms.
- Decision for Alejandro: what drives dopamine. Paper 2 uses right or wrong answers. Changes in an agent's health would fit MAT's aim better, but MAT has no health signal yet.
- **Done when** the task is learned, and is not learned with dopamine held constant.

### Goal F. Hold a memory

- Add competing prefrontal groups with learned excitation and inhibition.
- Task is trace conditioning. Show the stimulus for 150 ms, wait 200 ms, then trigger for 50 ms.
- **Done when** decoding 200 ms after the stimulus is clearly above chance across seeds, a new stimulus replaces the old one, and removing prefrontal inhibition breaks it. Sustained firing alone does not count, since runaway activity also persists.

### Goal G. Prune, then evolve

- Remove synapses that stay weak. Then let evolution change the Goal A table.
- **Done when** task performance holds with fewer synapses.

### Reading paper 2 carefully

- Check the equations on the PDF pages. Text extraction drops the minus signs in the decay terms.
- "Conscious" there means passing a working memory task.
- Its workspace has 100 neurons (80 excitatory, 20 inhibitory), hand-wired to tell digit 0 from digit 1.
- Its best trace result used 12 Hz spontaneous activity. MAT rests near 0.4 Hz, so do not copy that number without testing.

## Where the papers meet

Repeat Goal B before and after learning. The question is whether learning and survival pressure create cliques and cavities that were not designed in. Use the same amount of random pruning as the control.

## Order

A, B, C, then D, E, F, G. B can run on the current wiring first as a baseline. G needs A and E.