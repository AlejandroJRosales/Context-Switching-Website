// The shaders that pose people and billboards, and what each instance feeds them
import * as THREE from 'three';
import {
  NPC_TORSO_REGIONS, NPC_BUILD_BASE_MEAN, HUMAN_RIG, HUMAN_LEG, HUMAN_NECK, HUMAN_CROUCH,
  HUMAN_CROUCH_DROP, HUMAN_ARM_FLARE, HUMAN_PET, PET_BEND_LEVELS, NPC_WIDTH_LIMITS, NPC_GIRTH_STEPS, HUMAN_RAG_ROWS,
  HUMAN_LEAN, HUMAN_BOB, GUN_POSE, GUN_DRAW, GUN_RELOAD, HUMAN_ATLAS, HUMAN_FACE_TILE, HUMAN_BODY_TILE, BB_DIRS,
  BB_PHASES, BB_POSES, BB_BLOCK, BB_MIP_BIAS, BRAIN_IN_HEAD
} from './1-config.js';
import {
  FIST_STANCE, FIST_BODY, FIST_CLOSED
} from './1h-fist-fight.js';
import {
  downShare
} from './7c-body-poses.js';
import {
  GUN_PACK, keyGlsl
} from './7i-human-pose.js';

// Every rig geometry must carry all of them
export const HUMAN_INSTANCE_ATTRS = ['iPose', 'iGait', 'iLook', 'iAct', 'iShape', 'iDown', 'iHeadStep', 'iFight', 'iArmL', 'iArmR'];
// [down share, push angle, ground lift]
export function writeHumanDown(a, now, half, out, o) {
  const share = downShare(a, now), angle = a.downYaw - a.facingAngle;
  out[o] = share;
  out[o + 1] = angle;
  out[o + 2] = share > 0 ? Math.sin(share * Math.PI / 2) * (Math.abs(Math.cos(angle)) * half.depth + Math.abs(Math.sin(angle)) * half.width) : 0;
  out[o + 3] = 0;
}
export function writeHumanLook(L, look, shape, o) {
  look[o] = L.skinRGB; look[o + 1] = L.shirt; look[o + 2] = L.pants; look[o + 3] = L.code;
  for (let i = 0; i < NPC_TORSO_REGIONS.length; i++) shape[o + i] = L.shape[NPC_TORSO_REGIONS[i]];
}
// Cards widen by build alone
export const humanCardWidth = L => L.build / NPC_BUILD_BASE_MEAN[L.female ? 'female' : 'male'];
export function coatMaterial(map) {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(vec3(1.0), vColor, sampledDiffuseColor.a);');
  };
  m.customProgramCacheKey = () => 'quadruped-coat';
  return m;
}

const HUMAN_TORSO_WIDTH = NPC_TORSO_REGIONS.slice(1).reduce((expr, k, i) => {
  const y0 = HUMAN_RIG.widthAt[NPC_TORSO_REGIONS[i]], y1 = HUMAN_RIG.widthAt[k];
  return `mix(${expr}, iShape.${'xyzw'[i + 1]}, clamp((${y0.toFixed(3)} - y) / ${(y0 - y1).toFixed(3)}, 0.0, 1.0))`;
}, 'iShape.x');

// Declared here because the shader reads their count
export const HUMAN_RAG_BONES = [[0, 1], [1, 2], [3, 5], [4, 6], [5, 7], [6, 8], [9, 11], [10, 12], [11, 13], [12, 14]];
export const HUMAN_RAG_HEAD = 1;   // the head's place in that list
export const HUMAN_RAG_TEXELS = HUMAN_RAG_BONES.length * 2;   // rotation then translation per bone

export const HUMAN_VERTEX_PARS = /* glsl */`
      attribute vec4 rig;
      attribute vec3 pivot;
      attribute vec4 iPose;
      attribute vec4 iGait;
      attribute vec4 iLook;
      attribute vec4 iAct;   // a fist fight's stance share (0 for none), head turn and head nod, and w a pet or gun pose
      attribute vec4 iFight; // twist, lean, roll and sink, read only while iAct.x is over 0, as are the arms
      attribute vec4 iArmL, iArmR;   // shoulder, elbow, turn and raise
      attribute vec2 iHeadStep;      // x 1 opens the sides of the head to show the brain, and y is a fighter's step forward or back
      attribute vec4 iShape; // NPC_TORSO_REGIONS order, with limb girth in iLook.w
      attribute vec4 iDown;  // w 0 is the lying pose (down share, push angle, lift), w > 0 a ragdoll in row w - 1 with z its rise share
      uniform sampler2D humanRagdoll;   // each bone's rotation then translation per row
      vec4 ragTexel(float row, float col) {
        return texture2D(humanRagdoll, vec2((col + 0.5) / ${HUMAN_RAG_TEXELS}.0, (row + 0.5) / ${HUMAN_RAG_ROWS}.0));
      }
      vec3 quatRotate(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
      // Hands follow the lower arms and feet the lower legs, since neither has a bone
      float ragBone(float id) {
        if (id < 1.5) return 1.0;
        if (id < 3.5) return 0.0;
        if (id < 11.5) return id - 2.0;
        if (id < 13.5) return id - 8.0;
        return id - 6.0;
      }
      void ragBoneMove(float row, float bone, vec3 p, vec3 n, out vec3 op, out vec3 on) {
        vec4 q = ragTexel(row, bone * 2.0), t = ragTexel(row, bone * 2.0 + 1.0);
        op = quatRotate(q, p) + t.xyz; on = quatRotate(q, n);
      }
      // A seam ring goes part way between its two bones, so the joint stays closed
      void humanRagdollPose(vec3 p, vec3 n, out vec3 op, out vec3 on) {
        float row = iDown.w - 1.0, bone = ragBone(rig.x);
        ragBoneMove(row, bone, p, n, op, on);
        if (rig.w > 1.01 && rig.w < 1.99 && rig.x > 3.5 && rig.x < 11.5) {
          bool lowerPart = (rig.x > 5.5 && rig.x < 7.5) || rig.x > 9.5;
          float upperBone = lowerPart ? bone - 2.0 : bone;
          vec3 up, un, lp, ln;
          ragBoneMove(row, upperBone, p, n, up, un);
          ragBoneMove(row, upperBone + 2.0, p, n, lp, ln);
          float k = rig.w - 1.0;
          op = mix(up, lp, k); on = normalize(mix(un, ln, k));
        }
      }
      // Must match gunHandTurn in JavaScript
      float gunHandTurn(float side, float aimA1, float shoulderW, float target) {
        float L = ${(HUMAN_RIG.shoulder - HUMAN_RIG.at(GUN_POSE.gripAt)).toFixed(4)};
        float dx = side * L * ${HUMAN_ARM_FLARE.toFixed(3)} * shoulderW, dz = -L * sin(aimA1);
        float w = side * (target - ${HUMAN_RIG.shoulderX.toFixed(3)} * shoulderW), rho = length(vec2(dx, dz));
        float valid = clamp((rho - abs(w)) / 2.0, 0.0, 1.0);
        return valid * (acos(clamp(w / rho, -1.0, 1.0)) - atan(dz, dx));
      }
      float humanNeckWidth() { return 1.0 + ${HUMAN_NECK.share.toFixed(3)} * (iShape.x - 1.0); }
      // Above the shoulders it narrows to the neck, so the collar fits it at any weight
      float humanTorsoWidth(float y) {
        return mix(${HUMAN_TORSO_WIDTH}, humanNeckWidth(), smoothstep(${HUMAN_RIG.widthAt.shoulder.toFixed(3)}, ${HUMAN_RIG.at(HUMAN_RIG.neck.collar).toFixed(3)}, y));
      }
      vec2 humanTurn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
      void humanPose(inout vec3 p, inout vec3 n) {
        // Limbs thicken about their own axis, and the head and shoes keep their size
        float limbGirth = ${NPC_WIDTH_LIMITS[0].toFixed(3)} + floor(iLook.w / 64.0) / ${NPC_GIRTH_STEPS.toFixed(1)};
        if (rig.x > 3.5) {
          float axisX = rig.z * (rig.y < 1.5 ? ${HUMAN_RIG.shoulderX.toFixed(3)} + (${HUMAN_RIG.shoulder.toFixed(3)} - p.y) * ${HUMAN_ARM_FLARE.toFixed(3)}
            : ${HUMAN_RIG.legX.toFixed(3)} - (${HUMAN_RIG.hip.toFixed(3)} - max(p.y, ${HUMAN_RIG.ankle.toFixed(3)})) * ${HUMAN_RIG.legSplay.toFixed(3)});
          bool thighTop = rig.y > 1.5 && p.y > ${HUMAN_RIG.hip.toFixed(3)};   // true means it sits inside the pelvis, so it widens with it
          float g = rig.w > 2.5 ? 1.0 : thighTop ? humanTorsoWidth(p.y) : limbGirth;
          p.x = axisX * (rig.y < 1.5 ? iShape.x : thighTop ? g : iShape.w) + (p.x - axisX) * g;
          p.z *= g; n.xz /= g;
        } else if (rig.x > 1.5) {
          float w = humanTorsoWidth(p.y);
          if (p.y < ${HUMAN_RIG.hip.toFixed(3)}) w = min(w, limbGirth);   // the pelvis's end stays between the thighs
          p.xz *= w; n.xz /= w;
        } else if (rig.x > 0.5) {
          float neckW = humanNeckWidth(), w = p.y > ${HUMAN_RIG.at(HUMAN_RIG.neck.mid).toFixed(3)} ? min(neckW, ${HUMAN_NECK.topMax.toFixed(3)}) : neckW * ${HUMAN_NECK.baseFlare.toFixed(3)};
          p.xz *= w; n.xz /= w;
        }
        bool fighting = iAct.x > 0.0, fists = fighting && iAct.w > -0.5;   // someone holding a gun takes blows but makes no fists
        if (fists && rig.x > 11.5 && rig.x < 13.5) {
          float knuckles = ${HUMAN_RIG.at(FIST_CLOSED.knuckles).toFixed(3)}, handX = rig.z * (${HUMAN_RIG.shoulderX.toFixed(3)} + (${HUMAN_RIG.shoulder.toFixed(3)} - knuckles) * ${HUMAN_ARM_FLARE.toFixed(3)}) * iShape.x;
          if (p.y < knuckles) p.y = mix(p.y, knuckles + (p.y - knuckles) * ${FIST_CLOSED.fingers.toFixed(3)}, iAct.x);
          p.x = handX + (p.x - handX) * mix(1.0, ${FIST_CLOSED.width.toFixed(3)}, iAct.x);
        }
        vec3 restP = p, restN = n;   // what a ragdoll's bones move
        // Walk, run and fight arms fade out as the body goes down
        float upright = 1.0 - iDown.x;
        // iGait.w is a run share when positive and a crouch share when negative, since the two never mix
        float run = max(iGait.w, 0.0) * upright, crouch = max(-iGait.w, 0.0);
        float t = iGait.y, sw = iGait.z * upright * (1.0 - ${(1 - HUMAN_CROUCH.swingKept).toFixed(3)} * crouch), s = sin(t) * rig.z, c = cos(t) * rig.z;
        float petW = max(iAct.w, 0.0);   // a negative iAct.w is the gun pose, not a pet
        float petReach = mod(petW, 64.0) / 63.0;
        float petBend = ${HUMAN_PET.bend[0].toFixed(3)} + ${((HUMAN_PET.bend[1] - HUMAN_PET.bend[0]) / (PET_BEND_LEVELS - 1)).toFixed(4)} * mod(floor(petW / 64.0), ${PET_BEND_LEVELS.toFixed(1)});
        // The pelvis tilts too in a crouch, so its open top stays inside the torso
        float bendLean = ${HUMAN_CROUCH.lean.toFixed(3)} * crouch + petBend * petReach;
        float upperLean = sw * ${HUMAN_LEAN.swing.toFixed(3)} + run * ${HUMAN_LEAN.run.toFixed(3)} + bendLean;
        vec4 fight = fighting ? iFight : vec4(0.0);
        float planted = max(0.0, 1.0 - sw / ${FIST_BODY.stillSwing.toFixed(3)}) * (1.0 - crouch);   // 1 stands in the stance, 0 walks
        float sink = fight.w * planted, leanShift = fight.y * ${FIST_BODY.shiftPerLean.toFixed(3)} * planted;
        float shift = fighting ? leanShift + iHeadStep.y * planted : 0.0;   // the feet take the step, but don't follow the lean
        upperLean += fight.y;
        float a1 = 0.0, a2 = 0.0, a3 = 0.0, armTurn = 0.0, armOut = 0.0;
        if (rig.y > 1.5) {
          a1 = -sw * s;
          a2 = sw * (0.3 + (2.1 + 1.4 * run) * max(c, 0.0));
          a3 = -(a1 + a2) * 0.8 - 0.45 * sw * s;
          a1 += ${HUMAN_CROUCH.hip.toFixed(3)} * crouch;
          a2 += ${HUMAN_CROUCH.knee.toFixed(3)} * crouch;
          a3 -= ${(HUMAN_CROUCH.hip + HUMAN_CROUCH.knee).toFixed(3)} * crouch;
          if (fighting) {
            // Two bones from the hip to a foot that stays put while the body moves over it
            float thigh = ${(HUMAN_RIG.hip - HUMAN_RIG.knee).toFixed(3)}, shin = ${(HUMAN_RIG.knee - HUMAN_RIG.ankle).toFixed(3)};
            float footZ = rig.z * ${FIST_STANCE.feetApart.toFixed(3)} * iAct.x * planted - leanShift, down = thigh + shin - sink;
            float d = min(length(vec2(footZ, down)), thigh + shin - 0.001);
            float hipA = -atan(footZ, down) - acos(clamp((thigh * thigh + d * d - shin * shin) / (2.0 * thigh * d), -1.0, 1.0));
            float kneeA = ${Math.PI.toFixed(5)} - acos(clamp((thigh * thigh + shin * shin - d * d) / (2.0 * thigh * shin), -1.0, 1.0));
            a1 = mix(a1, hipA, planted); a2 = mix(a2, kneeA, planted); a3 = mix(a3, -hipA - kneeA, planted);
          }
        } else if (rig.y > 0.5) {
          a1 = sw * (0.85 + 0.5 * run) * s + ${HUMAN_CROUCH.arm.toFixed(3)} * crouch;
          a2 = -(0.14 + sw * (0.3 + 0.35 * max(-s, 0.0)) + 1.15 * run) + ${HUMAN_CROUCH.elbow.toFixed(3)} * crouch;
          if (fists) {
            vec4 arm = rig.z > 0.0 ? iArmL : iArmR;
            a1 = arm.x; a2 = arm.y; armTurn = arm.z; armOut = arm.w;
          }
          float pet = petReach * step(0.5, ${HUMAN_PET.arm.toFixed(1)} * rig.z);
          a1 = mix(a1, ${HUMAN_PET.shoulder[0].toFixed(3)} + ${(HUMAN_PET.shoulder[1] - HUMAN_PET.shoulder[0]).toFixed(3)} * mod(floor(petW / 256.0), 256.0) / 255.0, pet);
          a2 = mix(a2, ${HUMAN_PET.elbow.toFixed(3)}, pet);
          armTurn = mix(armTurn, floor(petW / 65536.0) / 255.0 * ${(2 * HUMAN_PET.turnMax).toFixed(3)} - ${HUMAN_PET.turnMax.toFixed(3)}, pet);
          // Both arms turn in so the hands meet, as in humanGunHand
          float gunHeld = step(iAct.w, -0.5) * upright;
          if (gunHeld > 0.0) {
            // Unpacked in humanGunPack's field order
            float gv = -iAct.w - 1.0;
            float gunAim = mod(gv, ${GUN_PACK.pitch[0].toFixed(1)}) / ${GUN_PACK.aim[1].toFixed(1)};
            float gunPitch = mod(floor(gv / ${GUN_PACK.pitch[0].toFixed(1)}), ${(GUN_PACK.pitch[1] + 1).toFixed(1)}) / ${GUN_PACK.pitch[1].toFixed(1)} * ${Math.PI.toFixed(4)} - ${(Math.PI / 2).toFixed(4)};
            float gunMove = mod(floor(gv / ${GUN_PACK.move[0].toFixed(1)}), ${(GUN_PACK.move[1] + 1).toFixed(1)}) / ${GUN_PACK.move[1].toFixed(1)};
            float gunHold = mod(floor(gv / ${GUN_PACK.hold[0].toFixed(1)}), ${(GUN_PACK.hold[1] + 1).toFixed(1)}) / ${GUN_PACK.hold[1].toFixed(1)};
            float gunReloading = floor(gv / ${GUN_PACK.reloading[0].toFixed(1)});   // 1 means the move share is the reload's, 0 the draw's reach
            float gunReach = gunMove * (1.0 - gunReloading);
            float reloadU = gunMove * gunReloading;   // 0 off a reload, where the keys give low ready
            float aimA1 = ${(-Math.PI / 2).toFixed(4)} - gunPitch - upperLean;   // straight along the view
            float gunSide = step(0.5, ${GUN_POSE.arm.toFixed(1)} * rig.z);   // 1 on the gun arm, 0 on the support arm
            float keyA1 = ${keyGlsl(GUN_RELOAD.gun, 1, 'reloadU')}, keyA2 = ${keyGlsl(GUN_RELOAD.gun, 2, 'reloadU')};
            float keyInward = ${keyGlsl(GUN_RELOAD.gun, 3, 'reloadU')};
            float readyA1 = mix(keyA1, aimA1, gunAim), readyA2 = keyA2 * (1.0 - gunAim);
            float gunA1 = mix(aimA1, mix(readyA1, ${GUN_DRAW.reach.shoulder.toFixed(3)}, gunReach), gunSide);
            float gunA2 = mix(0.0, mix(readyA2, ${GUN_DRAW.reach.elbow.toFixed(3)}, gunReach), gunSide);
            float w = gunHeld * gunHold * mix(gunAim, 1.0, gunSide);   // the support arm joins only as the gun is aimed
            a1 = mix(a1, gunA1, w);
            a2 = mix(a2, gunA2, w);
            float aimTurn = gunAim * gunHandTurn(rig.z, aimA1, iShape.x, mix(${GUN_POSE.twoHand.support.toFixed(3)}, ${GUN_POSE.twoHand.gun.toFixed(3)}, gunSide));
            float readyTurn = aimTurn + gunSide * rig.z * keyInward * (1.0 - gunAim);
            armTurn = gunHeld * gunHold * mix(readyTurn, rig.z * ${GUN_DRAW.reach.turn.toFixed(3)}, gunReach * gunSide);
            armOut = gunHeld * gunHold * gunReach * gunSide * rig.z * ${GUN_DRAW.reach.abduct.toFixed(3)};
            float supportW = gunHeld * gunHold * (1.0 - gunSide) * ${keyGlsl(GUN_RELOAD.support, 4, 'reloadU')};
            if (supportW > 0.0) {
              a1 = mix(a1, ${keyGlsl(GUN_RELOAD.support, 1, 'reloadU')}, supportW);
              a2 = mix(a2, ${keyGlsl(GUN_RELOAD.support, 2, 'reloadU')}, supportW);
              armTurn = mix(armTurn, rig.z * ${keyGlsl(GUN_RELOAD.support, 3, 'reloadU')}, supportW);
            }
          }
        }
        // seamShare is 0 or 1 except on a seam ring, which takes part of the joint's bend
        float seamShare = clamp(rig.w - 1.0, 0.0, 1.0);
        a2 *= seamShare; a3 *= step(2.5, rig.w);
        vec2 q = p.yz;
        if (rig.w > 0.5) {
          q = vec2(pivot.z, 0.0) + humanTurn(q - vec2(pivot.z, 0.0), a3);
          q = vec2(pivot.y, 0.0) + humanTurn(q - vec2(pivot.y, 0.0), a2);
          q = vec2(pivot.x, 0.0) + humanTurn(q - vec2(pivot.x, 0.0), a1);
        }
        // Before the lean, in the same order as humanPetHand and humanGunHand
        if (armOut != 0.0) {
          vec2 so = vec2(rig.z * ${HUMAN_RIG.shoulderX.toFixed(3)} * iShape.x, ${HUMAN_RIG.shoulder.toFixed(3)});
          p.yz = q;
          p.xy = so + humanTurn(p.xy - so, armOut);
          q = p.yz;
        }
        if (armTurn != 0.0) {
          vec2 sh = vec2(rig.z * ${HUMAN_RIG.shoulderX.toFixed(3)} * iShape.x, 0.0);
          p.yz = q;
          p.xz = sh + humanTurn(p.xz - sh, armTurn);
          q = p.yz;
        }
        float headShare = rig.x < 0.5 ? 1.0 : rig.x < 1.5 ? 0.4 : 0.0, nod = fighting ? iAct.z * headShare : 0.0, look = fighting ? iAct.y * headShare : 0.0;
        if (fighting && headShare > 0.0) {
          vec3 neck = vec3(0.0, ${HUMAN_RIG.at(HUMAN_RIG.neck.pivot).toFixed(3)}, ${HUMAN_RIG.neck.z.toFixed(3)});
          p.yz = neck.yz + humanTurn(p.yz - neck.yz, nod);
          p.xz = neck.xz + humanTurn(p.xz - neck.xz, look);
          q = p.yz;
        }
        float lean = (rig.x < 2.5 || abs(rig.y - 1.0) < 0.5) ? upperLean : (abs(rig.x - 3.0) < 0.5 ? bendLean : 0.0);
        // The waist seam goes part way, so it stays closed when the torso leans over a still pelvis
        if (rig.w > 0.5 && rig.x > 1.5 && rig.x < 3.5) lean = mix(bendLean, upperLean, seamShare);
        q = vec2(${HUMAN_RIG.hip.toFixed(3)}, 0.0) + humanTurn(q - vec2(${HUMAN_RIG.hip.toFixed(3)}, 0.0), lean);
        p.yz = q;
        // The hips take part of the twist, which fades down the legs to feet that stay put
        float upperShare = abs(rig.x - 3.0) < 0.5 ? 0.0 : rig.x < 2.5 || abs(rig.y - 1.0) < 0.5 ? 1.0 : 0.0;
        if (rig.w > 0.5 && rig.x > 1.5 && rig.x < 3.5) upperShare = seamShare;
        float legShare = rig.y > 1.5 ? smoothstep(${HUMAN_RIG.ankle.toFixed(3)}, ${HUMAN_RIG.hip.toFixed(3)}, restP.y) : 1.0;
        float roll = fight.z * upperShare, twist = fight.x * mix(${FIST_BODY.hipShare.toFixed(3)} * legShare, 1.0, upperShare);
        if (fighting) {
          vec2 hipXY = vec2(0.0, ${HUMAN_RIG.hip.toFixed(3)});
          p.xy = hipXY + humanTurn(p.xy - hipXY, roll);
          p.xz = humanTurn(p.xz, twist);
          p.z += shift;
        }
        p.y -= sink + ${HUMAN_LEG.toFixed(3)} * (1.0 - cos(sw * sin(t))) * ${HUMAN_BOB.toFixed(3)} + ${HUMAN_CROUCH_DROP.toFixed(3)} * crouch;   // as in humanGaitTerms
        n.yz = humanTurn(n.yz, a1 + a2 + a3);
        n.xy = humanTurn(n.xy, armOut);
        n.xz = humanTurn(n.xz, armTurn);
        n.yz = humanTurn(n.yz, nod);
        n.xz = humanTurn(n.xz, look);
        n.yz = humanTurn(n.yz, lean);
        n.xy = humanTurn(n.xy, roll);
        n.xz = humanTurn(n.xz, twist);
        // iDown.z raises the lying body so it is not halfway through the ground
        if (iDown.x > 0.0) {
          float tip = iDown.x * ${(Math.PI / 2).toFixed(4)};
          p.xz = humanTurn(p.xz, iDown.y); n.xz = humanTurn(n.xz, iDown.y);
          vec2 ly = humanTurn(vec2(p.y - ${HUMAN_RIG.foot.toFixed(3)}, p.z), tip);
          p.y = ${HUMAN_RIG.foot.toFixed(3)} + ly.x + iDown.z; p.z = ly.y;
          vec2 lyn = humanTurn(n.yz, tip); n.y = lyn.x; n.z = lyn.y;
          p.xz = humanTurn(p.xz, -iDown.y); n.xz = humanTurn(n.xz, -iDown.y);
        }
        if (iDown.w > 0.5) {
          vec3 rp, rn;
          humanRagdollPose(restP, restN, rp, rn);
          p = mix(rp, p, iDown.z); n = normalize(mix(rn, n, iDown.z));
        }
        float cy = cos(iPose.w), sy = sin(iPose.w);
        p = vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy) * iGait.x + iPose.xyz;
        n = vec3(n.x * cy + n.z * sy, n.y, n.z * cy - n.x * sy);
        // The inside of a head and neck, which have no side otherwise, shrinks to a point unless the head is open
        if (rig.x < 1.5 && rig.z > 0.5 && iHeadStep.x < 0.5) p = iPose.xyz;
      }
      #ifndef HUMAN_DEPTH
      varying float vHeadOpenX; // how far to the side on an open head, 0 everywhere else
      varying vec2 vHumanUv;
      varying vec3 vHumanSkin, vHumanShirt, vHumanPants;
      vec3 humanColor(float c) { vec3 v = floor(c / vec3(65536.0, 256.0, 1.0)); v.yz -= v.xy * 256.0; return pow(v / 255.0, vec3(2.2)); }
      #endif
    `;
export const HUMAN_VERTEX_MAIN = /* glsl */`
      vec3 objectNormal = vec3(normal);
      vec3 humanPos = vec3(position);
      vHeadOpenX = rig.x < 0.5 ? position.x * iHeadStep.x : 0.0;
      humanPose(humanPos, objectNormal);
      float hLimb = floor(iLook.w / 64.0), hRest = iLook.w - hLimb * 64.0, hOutfit = floor(hRest / 8.0), hFace = hRest - hOutfit * 8.0;
      vec2 hTile = rig.x < 1.5 ? vec2(mod(hFace, 2.0) * ${HUMAN_FACE_TILE[0]}.0, floor(hFace / 2.0) * ${HUMAN_FACE_TILE[1]}.0)
        : (hOutfit < 1.5 ? vec2(${HUMAN_ATLAS / 2}.0, hOutfit * ${HUMAN_BODY_TILE[1]}.0)
          : vec2(mod(hOutfit, 2.0) * ${HUMAN_BODY_TILE[0]}.0, ${HUMAN_ATLAS / 2}.0 + floor(hOutfit / 2.0 - 1.0) * ${HUMAN_BODY_TILE[1]}.0));
      vHumanUv = (hTile + uv * (rig.x < 1.5 ? vec2(${HUMAN_FACE_TILE[0]}.0, ${HUMAN_FACE_TILE[1]}.0) : vec2(${HUMAN_BODY_TILE[0]}.0, ${HUMAN_BODY_TILE[1]}.0))) / ${HUMAN_ATLAS}.0;
      vHumanSkin = humanColor(iLook.x);
      vHumanShirt = humanColor(iLook.y);
      vHumanPants = humanColor(iLook.z);
    `;

// People code sits before '#include <common>' for the minifier, and uniform objects let humanDetail swap atlases
export function humanMaterials(paint, mask, ragdoll) {
  const lit = new THREE.MeshLambertMaterial();
  lit.onBeforeCompile = sh => {
    sh.uniforms.humanPaint = paint;
    sh.uniforms.humanMask = mask;
    sh.uniforms.humanRagdoll = { value: ragdoll };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', HUMAN_VERTEX_PARS + '\n#include <common>')
      .replace('#include <beginnormal_vertex>', HUMAN_VERTEX_MAIN)
      .replace('#include <begin_vertex>', 'vec3 transformed = humanPos;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D humanPaint, humanMask;
          varying float vHeadOpenX;
          varying vec2 vHumanUv;
          varying vec3 vHumanSkin, vHumanShirt, vHumanPants;
#include <common>`).replace('#include <map_fragment>', `
          if (abs(vHeadOpenX) > ${BRAIN_IN_HEAD.openFromX.toFixed(3)}) discard;
          vec3 hMask = texture2D(humanMask, vHumanUv).rgb;
          diffuseColor.rgb *= texture2D(humanPaint, vHumanUv).rgb * (vHumanSkin * hMask.r + vHumanShirt * hMask.g + vHumanPants * hMask.b
            + max(0.0, 1.0 - hMask.r - hMask.g - hMask.b));`);
  };
  lit.customProgramCacheKey = () => 'human-rig-lit';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => {
    sh.uniforms.humanRagdoll = { value: ragdoll };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#define HUMAN_DEPTH\n' + HUMAN_VERTEX_PARS + '\n#include <common>').replace('#include <begin_vertex>',
      'vec3 transformed = vec3(position); vec3 humanNormal = vec3(normal); humanPose(transformed, humanNormal);');
  };
  depth.customProgramCacheKey = () => 'human-rig-depth';
  return { lit, depth };
}

const BB_VERTEX_PARS = /* glsl */`
      attribute vec4 bPose;    // rig origin x, y, z, facing
      attribute vec4 bFrame;   // frame side and bottom in metres, look, pose
      attribute float bWidth;  // over the baked body's width, 1 for animals
      uniform vec2 bbGrid;     // atlas frames across and down
      varying vec2 vBbUv;
      #ifndef BB_DEPTH
      attribute vec4 bTint;    // packed sRGB, skin, shirt, pants and hair for people, or the coat for animals
      varying vec3 vBbAxes;    // orients the frame's normals
      varying vec3 vBbTint0, vBbTint1, vBbTint2, vBbTint3;
      vec3 bbColor(float c) { vec3 v = floor(c / vec3(65536.0, 256.0, 1.0)); v.yz -= v.xy * 256.0; return pow(v / 255.0, vec3(2.2)); }
      #endif
    `;
const BB_VERTEX_MAIN = /* glsl */`
      // An orthographic view, such as the sun's shadow camera, has no eye point to face
      vec2 bbTo = isPerspectiveMatrix(projectionMatrix) ? cameraPosition.xz - bPose.xz : vec2(viewMatrix[0][2], viewMatrix[2][2]);
      float bbLen = length(bbTo);
      bbTo = bbLen > 1e-6 ? bbTo / bbLen : vec2(0.0, 1.0);
      float bbCos = cos(bPose.w), bbSin = sin(bPose.w);
      // Right-hand views mirror a left-hand frame
      float bbDir = floor(atan(bbTo.x * bbCos - bbTo.y * bbSin, bbTo.x * bbSin + bbTo.y * bbCos) * ${(BB_DIRS / (2 * Math.PI)).toFixed(6)} + 0.5);
      float bbFlip = bbDir < -0.5 ? -1.0 : 1.0;
      // A mirror swaps the legs, so a walk frame shows half a cycle on
      float bbPose = bbFlip < 0.0 && bFrame.w > 0.5 ? 1.0 + floor(mod(bFrame.w + ${(BB_PHASES / 2 - 0.5).toFixed(1)}, ${BB_PHASES}.0)) : bFrame.w;
      float bbCell = bFrame.z * ${BB_BLOCK}.0 + abs(bbDir) * ${BB_POSES}.0 + bbPose;
      float bbRow = floor((bbCell + 0.5) / bbGrid.x);
      vBbUv = vec2(bbCell - bbRow * bbGrid.x + (bbFlip > 0.0 ? position.x : 1.0 - position.x), bbRow + position.y) / bbGrid;
      vec3 bbToward = vec3(bbTo.x, 0.0, bbTo.y);
      vec3 bbAxis = bPose.xyz + vec3(0.0, bFrame.y + position.y * bFrame.x, 0.0);
      vec3 bbPos = bbAxis + vec3(bbTo.y, 0.0, -bbTo.x) * ((position.x - 0.5) * bFrame.x * bWidth);
      #ifndef BB_DEPTH
      float bbView = bPose.w + bbDir * ${(2 * Math.PI / BB_DIRS).toFixed(6)};
      vBbAxes = vec3(sin(bbView), cos(bbView), bbFlip);
      vBbTint0 = bbColor(bTint.x); vBbTint1 = bbColor(bTint.y); vBbTint2 = bbColor(bTint.z); vBbTint3 = bbColor(bTint.w);
      #endif
    `;
// 0 tint weights, 1 untinted colour and hair, 2 normal
export const BB_BAKE_OUT = /* glsl */`
      uniform int bakeMode;
      vec4 bakeOut(vec3 tints, vec3 fixedColor, float hairWeight, vec3 n) {
        if (bakeMode == 0) return vec4(sqrt(tints), 1.0);
        if (bakeMode == 1) return vec4(sqrt(fixedColor), sqrt(0.5 * hairWeight));
        return vec4(normalize(n) * 0.5 + 0.5, 1.0);
      }
    `;

export function billboardMaterials(atlases, grid) {
  const lit = new THREE.MeshLambertMaterial();
  lit.shadowSide = THREE.DoubleSide;   // casting cards face the sun, so no face is culled
  lit.onBeforeCompile = sh => {
    sh.uniforms.bbAtlas0 = { value: atlases[0] };
    sh.uniforms.bbAtlas1 = { value: atlases[1] };
    sh.uniforms.bbAtlas2 = { value: atlases[2] };
    sh.uniforms.bbGrid = { value: grid };
    // Looked up on the centre line, so the card doesn't shadow itself
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', BB_VERTEX_PARS + '\n#include <common>')
      .replace('#include <beginnormal_vertex>', BB_VERTEX_MAIN + '\nvec3 objectNormal = bbToward;')
      .replace('#include <begin_vertex>', 'vec3 transformed = bbPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_SHADOWMAP\nworldPosition = vec4(bbAxis, 1.0);\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D bbAtlas0, bbAtlas1, bbAtlas2;
          varying vec2 vBbUv;
          varying vec3 vBbAxes, vBbTint0, vBbTint1, vBbTint2, vBbTint3;
#include <common>`).replace('#include <map_fragment>', `
          vec4 bbCover = texture2D(bbAtlas0, vBbUv, ${BB_MIP_BIAS.toFixed(2)});
          if (bbCover.a < 0.5) discard;
          float bbInv = 1.0 / bbCover.a;
          vec3 bbW = bbCover.rgb * bbInv;
          vec4 bbFix = texture2D(bbAtlas1, vBbUv, ${BB_MIP_BIAS.toFixed(2)}) * bbInv;
          diffuseColor.rgb *= vBbTint0 * (bbW.r * bbW.r) + vBbTint1 * (bbW.g * bbW.g) + vBbTint2 * (bbW.b * bbW.b)
            + vBbTint3 * (2.0 * bbFix.a * bbFix.a) + bbFix.rgb * bbFix.rgb;`).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          vec3 bbN = texture2D(bbAtlas2, vBbUv, ${BB_MIP_BIAS.toFixed(2)}).rgb * (2.0 * bbInv) - 1.0;
          bbN.x *= vBbAxes.z;
          normal = normalize((viewMatrix * vec4(vBbAxes.y * bbN.x + vBbAxes.x * bbN.z, bbN.y, vBbAxes.y * bbN.z - vBbAxes.x * bbN.x, 0.0)).xyz);`);
  };
  lit.customProgramCacheKey = () => 'npc-billboard-lit';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => {
    sh.uniforms.bbAtlas0 = { value: atlases[0] };
    sh.uniforms.bbGrid = { value: grid };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#define BB_DEPTH\n' + BB_VERTEX_PARS + '\n#include <common>')
      .replace('#include <begin_vertex>', BB_VERTEX_MAIN + '\nvec3 transformed = bbPos;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D bbAtlas0;
          varying vec2 vBbUv;
#include <common>`).replace('#include <map_fragment>', `if (texture2D(bbAtlas0, vBbUv, ${BB_MIP_BIAS.toFixed(2)}).a < 0.5) discard;`);
  };
  depth.customProgramCacheKey = () => 'npc-billboard-depth';
  return { lit, depth };
}
