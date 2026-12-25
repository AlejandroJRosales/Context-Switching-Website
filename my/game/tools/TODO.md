# Nova Orbis to-do

## Zombies

- **Hearing as a heritable trait.** Zombies (and the other rule-AI animals) sense only by sight today. Hearing needs its own sim-side sound events: the `sound` port is playback only and does nothing with sound off, and NPC footsteps come from the renderer, whose LOD would break "every creature gets the same update rate and precision". Gunshots are already raised in sim code (`shootStep`, the player's gun in 8e). Decide which sounds count, the hearing range and its energy cost.
- **Team goals and group dynamics.** Zombies hunting together, and other group behaviour. Not started.

## Drawing

- **Middle models.** A simpler model drawn between the close one and the far one, for people, deer, coyotes and cars, and for anything else that turns out to cost enough. It changes drawing only, so every creature keeps the same update rate and precision at any distance.
  - Measure first. Read `interval`, `Main render` and `People` in the Debug readout on High and Low, in a crowd on the phone. Start only if triangles are what slows the frame.
  - Try one kind first, and undo it if `interval` does not drop.
  - Parked cars look like the best first try. A sedan is 1,298 triangles and a truck 1,378, there is one model at every distance, and each shape is one mesh for the whole map (`buildParkedShape` in `6k-streets.js`), so every parked car is drawn whenever any is in view. Count them on a city map first. Splitting the mesh by map cell may save as much as a simpler model.
  - People are 558 triangles each and share one draw, so a middle model adds about one draw call per pass.
  - Animals go from the close model straight to a billboard, at `HIGH_NPC_LOD_DIST` or `LOW_NPC_LOD_DIST`, as people do. Deer are 580 triangles for a male and 502 for a female, over 8 draw calls, so a middle one should be a single merged mesh to keep the added draw calls low.
  - The switch should not show, so the outline, colours and walk pose must match the close model at that distance.