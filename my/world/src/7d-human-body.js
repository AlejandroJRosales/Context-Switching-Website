// A person's build, looks and condition, for people and the player alike
import {
  NEED_FULL, REGEN_MIN_SHARE, REGEN_COST_SHARE, NPC_REF_BMI, NPC_REF_BODY_FAT, fightMassShare, LB_PER_KG, M_PER_IN,
  NPC_BODY_POP, NPC_ADULT_AGE, HUMAN_FACE_VARIANTS, HUMAN_OUTFITS, HUMAN_SHIRTS, HUMAN_PANTS, HUMAN_SUITS,
  NPC_SOMATOTYPES, NPC_BODY_FAT_LIMITS, NPC_TORSO_REGIONS, NPC_RATING_SPREAD, NPC_RATING_LIMITS, NPC_BODY_TRAITS,
  NPC_PACE_LEAN_EXP, NPC_PACE_LIMITS, NPC_LEAN_INDEX_BASE, NPC_LEAN_REF_RATING, NPC_LEAN_PER_MESO, NPC_LEAN_PER_ECTO,
  NPC_BUILD_BASE, NPC_BUILD_BASE_MEAN, NPC_WIDTH_LIMITS, NPC_BODY_SHAPE, NPC_GIRTH_STEPS, HUMAN_SKIN,
  NPC_BODY_TYPE_HERITABILITY, NPC_BODY_HERITABILITY
} from './1-config.js';
import {
  clamp01, tools
} from './2-core.js';

export function conditionShare(health, maxHealth, foodNeed, waterNeed) {
  const healthShare = clamp01(health / maxHealth);
  const energyShare = 1 - clamp01(Math.max(foodNeed, waterNeed) / NEED_FULL);
  return healthShare * energyShare;
}
// Needs run from 0 (full) to needFull (empty)
export function regenStep(body, maxHealth, needFull, fillSharePerS, dt) {
  const maxNeed = needFull * (1 - REGEN_MIN_SHARE);
  if (body.foodNeed > maxNeed || body.waterNeed > maxNeed) return;
  const healed = Math.min(fillSharePerS * dt * maxHealth, maxHealth - body.health);
  if (!(healed > 0)) return;
  const cost = healed / maxHealth * REGEN_COST_SHARE * needFull;
  body.health += healed;
  body.foodNeed = Math.min(needFull, body.foodNeed + cost);
  body.waterNeed = Math.min(needFull, body.waterNeed + cost);
}
function humanBmi(sex, look) {
  return look ? look.bmi : NPC_REF_BMI[sex];
}
export function humanMassKg(sex, look, heightM) {
  return humanBmi(sex, look) * heightM * heightM;
}
export function humanFightMassKg(sex, look, heightM) {
  return humanMassKg(sex, look, heightM) * fightMassShare(look ? look.bodyFat : NPC_REF_BODY_FAT[sex]);
}
export function personInfoKey(age, sex, look, heightM) {
  const lb = Math.round(humanMassKg(sex, look, heightM) * LB_PER_KG);
  const inches = Math.round(heightM / M_PER_IN);
  return ((age + 2) * 1000 + inches) * 10000 + lb;
}
const personInfoLb = key => key % 10000;
// As shown in the readout
const MUSCLE_SHARE_OF_LEAN = 0.5;
const BODY_TYPE_NAMES = { meso: 'Meso', endo: 'Endo', ecto: 'Ecto' };
function humanBodyType(look) {
  let best = null;
  for (const k in BODY_TYPE_NAMES) {
    const rating = look ? look[k] : NPC_BODY_POP[k].mean;
    if (best === null || rating > best.rating) best = { k, rating };
  }
  return BODY_TYPE_NAMES[best.k];
}
export function personBodyFields(key, sex, look) {
  const lb = personInfoLb(key), fatShare = look ? look.bodyFat : NPC_REF_BODY_FAT[sex];
  return [`Fat ${Math.round(lb * fatShare)} lb`, `Muscle ${Math.round(lb * (1 - fatShare) * MUSCLE_SHARE_OF_LEAN)} lb`, humanBodyType(look)];
}
export const feetInches = inches => `${Math.floor(inches / 12)}'${inches % 12}"`;
export function personInfoFields(key, sex) {
  const lb = personInfoLb(key), inches = Math.floor(key / 10000) % 1000, age = Math.floor(key / 1e7) - 2;
  return [`Age ${age < 0 ? '<' + NPC_ADULT_AGE : age}`, sex === 'male' ? 'M' : 'F', feetInches(inches), `${lb} lb`];
}

export function humanLook(sex) {
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const outfit = Math.floor(Math.random() * HUMAN_OUTFITS), shirt = outfit === 5 ? pick(HUMAN_SUITS) : pick(HUMAN_SHIRTS);
  const look = {
    tone: Math.random(), variant: Math.floor(Math.random() * HUMAN_FACE_VARIANTS), female: sex === 'female',
    bodyType: 0, endo: 0, meso: 0, ecto: 0, bodyFat: 0, bmi: 0, pace: 1, build: 0, shape: newShape(), outfit, shirt,
    pants: outfit === 5 ? shirt : pick(HUMAN_PANTS), skinRGB: 0, code: 0
  };
  drawFounderBody(look);
  setHumanBody(look);
  packHumanLook(look);
  return look;
}

const clampTo = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const PURE_TYPE = { ecto: 'ectomorph', meso: 'mesomorph', endo: 'endomorph' };

export function customizeHumanLook(L, { bodyType, bodyFat, bmi }) {
  L.bodyType = NPC_SOMATOTYPES.findIndex(t => t.name === PURE_TYPE[bodyType]);
  for (const k in BODY_TYPE_NAMES) setBodyTrait(L, k, 0);
  L.bodyFat = clampTo(bodyFat, NPC_BODY_FAT_LIMITS);
  setHumanBody(L);
  L.bmi = bmi;
  setHumanShape(L);
  packHumanLook(L);
}
const bodyPop = (trait, female) => trait === 'bodyFat' ? NPC_BODY_POP.bodyFat[female ? 'female' : 'male'] : NPC_BODY_POP[trait];
const newShape = () => Object.fromEntries([...NPC_TORSO_REGIONS, 'limb'].map(k => [k, 1]));

function pickBodyType() {
  let roll = Math.random() * NPC_SOMATOTYPES.reduce((s, t) => s + t.weight, 0);
  const i = NPC_SOMATOTYPES.findIndex(t => (roll -= t.weight) < 0);
  return i < 0 ? NPC_SOMATOTYPES.length - 1 : i;
}
const typeCurve = (typeIndex, trait, female) => {
  const t = NPC_SOMATOTYPES[typeIndex];
  return trait === 'bodyFat' ? t.bodyFat[female ? 'female' : 'male'] : [t.ratings[trait], NPC_RATING_SPREAD];
};
function setBodyTrait(L, trait, z) {
  const [mean, sd] = typeCurve(L.bodyType, trait, L.female);
  L[trait] = clampTo(mean + sd * z, trait === 'bodyFat' ? NPC_BODY_FAT_LIMITS : NPC_RATING_LIMITS);
}

function drawFounderBody(L) {
  L.bodyType = pickBodyType();
  for (const k of NPC_BODY_TRAITS) setBodyTrait(L, k, tools.gauss());
}

function setHumanBody(L) {
  const sex = L.female ? 'female' : 'male';
  const leanIndex = NPC_LEAN_INDEX_BASE[sex] + NPC_LEAN_PER_MESO * (L.meso - NPC_LEAN_REF_RATING) + NPC_LEAN_PER_ECTO * (L.ecto - NPC_LEAN_REF_RATING);
  L.bmi = leanIndex / (1 - L.bodyFat);                   // lean mass / (1 - fat), per m^2
  L.pace = clampTo(((1 - L.bodyFat) / (1 - NPC_REF_BODY_FAT[sex])) ** NPC_PACE_LEAN_EXP, NPC_PACE_LIMITS);
  setHumanShape(L);
}

function setHumanShape(L) {
  const sex = L.female ? 'female' : 'male', base = NPC_BUILD_BASE[sex], baseMean = NPC_BUILD_BASE_MEAN[sex];
  L.build = clampTo(baseMean + Math.sqrt(L.bmi / NPC_REF_BMI[sex]) - 1, NPC_WIDTH_LIMITS);
  const share = k => base[k] / baseMean;
  const rel = {};
  for (const k in NPC_BODY_SHAPE) {
    rel[k] = 1;
    for (const t in NPC_BODY_SHAPE[k]) {
      const p = bodyPop(t, L.female);
      rel[k] += NPC_BODY_SHAPE[k][t] * (L[t] - p.mean) / p.sd;
    }
  }
  // Dividing by the torso mean moves width between regions without changing the build
  let torsoMean = 0;
  for (const k of NPC_TORSO_REGIONS) torsoMean += share(k) * rel[k] / NPC_TORSO_REGIONS.length;
  for (const k of NPC_TORSO_REGIONS) L.shape[k] = clampTo(L.build * share(k) * rel[k] / torsoMean, NPC_WIDTH_LIMITS);
  L.shape.limb = clampTo(L.build * share('limb') * rel.limb, NPC_WIDTH_LIMITS);
}

// For the billboards
export function averageHumanLook(female, outfit, variant) {
  const sex = female ? 'female' : 'male';
  const L = {
    tone: 0, variant, female, endo: NPC_BODY_POP.endo.mean, meso: NPC_BODY_POP.meso.mean, ecto: NPC_BODY_POP.ecto.mean,
    bodyFat: NPC_BODY_POP.bodyFat[sex].mean, bmi: NPC_REF_BMI[sex], build: 0, shape: newShape(), outfit, shirt: 0,
    pants: 0, skinRGB: 0, code: 0
  };
  setHumanShape(L);
  packHumanLook(L);
  return L;
}

// face + outfit * 8 + girth * 64
function packHumanLook(L) {
  const t = L.tone * (HUMAN_SKIN.length - 1), i = Math.min(HUMAN_SKIN.length - 2, Math.floor(t)), f = t - i;
  const mix = sh => Math.round(((HUMAN_SKIN[i] >> sh) & 255) * (1 - f) + ((HUMAN_SKIN[i + 1] >> sh) & 255) * f);
  L.skinRGB = mix(16) * 65536 + mix(8) * 256 + mix(0);
  L.code = (L.female ? HUMAN_FACE_VARIANTS : 0) + L.variant + L.outfit * 8 +
    Math.round((L.shape.limb - NPC_WIDTH_LIMITS[0]) * NPC_GIRTH_STEPS) * 64;
}

export function inheritHumanLook(L, a, b) {
  L.tone = Math.max(0, Math.min(1, (a.tone + b.tone) / 2 + (Math.random() - 0.5) * 0.12));
  L.variant = (Math.random() < 0.5 ? a : b).variant;
  L.bodyType = Math.random() < NPC_BODY_TYPE_HERITABILITY ? (Math.random() < 0.5 ? a : b).bodyType : pickBodyType();
  const zOf = (P, k) => { const [mean, sd] = typeCurve(P.bodyType, k, P.female); return (P[k] - mean) / sd; };
  for (const k of NPC_BODY_TRAITS) {
    const h = NPC_BODY_HERITABILITY[k], midZ = (zOf(a, k) + zOf(b, k)) / 2;
    setBodyTrait(L, k, h * midZ + Math.sqrt(1 - h * h / 2) * tools.gauss());
  }
  setHumanBody(L);
  packHumanLook(L);
}
