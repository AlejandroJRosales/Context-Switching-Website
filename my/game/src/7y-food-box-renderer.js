// Draws the food boxes in view. Their mesh is 6m's and their rules are 5b's
import * as THREE from 'three';
import {
  FOOD_BOX_SIZE
} from './1-config.js';
import {
  invalidate
} from './2-core.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  foodBoxMesh
} from './6m-places.js';
import {
  npcOnScreen
} from './7h-view-frustum.js';

export const foodBoxView = {
  _now: [], _m: new THREE.Matrix4(),

  // Rewritten only when the visible crates change
  render() {
    const mesh = foodBoxMesh.mesh;
    if (!mesh) return;
    const now = this._now, shown = foodBoxMesh.shown, r = FOOD_BOX_SIZE * 0.87;
    now.length = 0;
    for (const c of foodBoxes.list) if (npcOnScreen(c.position.x, c.position.y, c.position.z, r)) now.push(c.i);
    let same = !foodBoxes.dirty && now.length === shown.length;
    for (let i = 0; same && i < now.length; i++) same = now[i] === shown[i];
    if (same) return;
    for (let i = 0; i < now.length; i++) {
      const q = foodBoxes.list[now[i]].position;
      mesh.setMatrixAt(i, this._m.makeTranslation(q.x, q.y, q.z));
      shown[i] = now[i];
    }
    shown.length = now.length;
    mesh.count = now.length;
    mesh.instanceMatrix.needsUpdate = true;
    foodBoxes.dirty = false;
    invalidate();
  }
};
