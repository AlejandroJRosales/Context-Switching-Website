// The engine's only view of terrain and water. Bump providers.version when heights under existing entities change

// Implemented by CityWorld, WildernessWorld and IntroWorld
export const providers = { active: null, version: 0 };
export const _surf = { base: 0, dip: 0, float: 1 };

export function groundAt(x, z) { return providers.active ? providers.active.heightAt(x, z) : 0; }
export function isWaterAt(x, z) { return providers.active ? providers.active.isWater(x, z) : false; }
// The floor indoors, the water surface over water, else the ground
export function baseAt(x, z) { providers.active.surface(x, z, _surf); return _surf.base; }
// The base, or the bed below it in water
export function surfaceY(x, z) { providers.active.surface(x, z, _surf); return _surf.base + _surf.dip; }

// Per-entity memo, recomputed on a move or a new providers.version
export function surfaceFor(ent, x, z) {
  if (ent._hx === x && ent._hz === z && ent._hv === providers.version) return ent._h;
  providers.active.surface(x, z, _surf);
  ent._hx = x; ent._hz = z; ent._hv = providers.version;
  ent._h = _surf.dip; ent._b = _surf.base; ent._fd = _surf.float;
  return ent._h;
}
