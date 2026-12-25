// The player's needs, injuries, items, crafting and loot in the Survivor modes
import {
  PLAYER_RADIUS, PLANT_MAX_HEALTH, SPECIES, BROKEN_BONE, PLANT_BITE_NUTRITION
} from './1-config.js';
import {
  ICONS
} from './1e-icons.js';

export const SURVIVOR_CONFIG = {
  maxHealth: 100,
  needs: {
    foodPerS: 100 / (20 * 60),    // empty in 20 min
    waterPerS: 100 / (10 * 60),   // empty in 10 min
    drinkPerS: 10,
    sprintCost: 2,
    starvingPerS: 0.5,
    parchedPerS: 1
  },
  reach: { radius: PLAYER_RADIUS + 0.45, height: 1.5 },   // metres
  squatS: 1,
  punch: { reachM: 1.1, coneCos: 0.5 },   // coneCos is the cosine of the half angle
  fall: { safeM: 3, damagePerM: 10 },                    // about 13 m is lethal
  plantShare: 0.01,
  meatDeerShare: 0.1,
  flash: { minDamage: 0.5, maxOpacity: 0.3, fullAtDamage: 20, fadeS: 0.9 },
  bodyEmptyShare: 0.3,
  // The magazine starts full, with spareMags in reserve
  startGun: { item: 'glock', spareMags: 2 },
  // `ground` items can be picked up again after a drop
  inventory: {
    keys: ['Digit1', 'Digit2', 'Digit3'],
    menuKeys: { use: 'Digit1', drop: 'Digit2', close: 'Digit3' },
    items: {
      crate: { icon: ICONS.box, label: 'Box', action: 'open' },
      water: { icon: ICONS.water, label: 'Bottled water', action: 'drink', water: 25, loot: 45, ground: true },
      plant: { icon: ICONS.plant, label: 'Plant', action: 'eat', loot: 45, get food() { return playerPlantFood(PLANT_MAX_HEALTH); } },
      meat: { icon: ICONS.meat, label: 'Meat', action: 'eat', loot: 10, get food() { return SPECIES.deer.health * SURVIVOR_CONFIG.meatDeerShare; } },
      bandage: { icon: ICONS.bandage, label: 'Bandage', action: 'treat', cures: ['brokenBone'], loot: 10 },
      glock: { icon: ICONS.gun, label: 'Glock 19', action: 'equip', weapon: 'glock19', loot: 2, ground: true }
    }
  },
  // At least sureDamageShare of maxHealth always injures, and less than that by chanceBelowSure
  injuries: {
    brokenBone: { icon: '\u{1F9B4}', label: 'Broken bone', ...BROKEN_BONE, noRun: true }
  },
  craft: {
    key: 'Digit4',
    recipes: [
      { uses: ['plant', 'plant'], makes: 'bandage' }
    ]
  },
  causes: {
    fall: 'Fell to your death',
    coyote: 'Killed by a coyote',
    starving: 'Starved',
    parched: 'Died of thirst',
    human: 'Shot by a person',  // the only living people who hurt the player
    zombie: 'Killed by a zombie',
    turned: 'Turned into a zombie'
  }
};

export function playerPlantFood(bites) { return bites * PLANT_MAX_HEALTH * PLANT_BITE_NUTRITION * SURVIVOR_CONFIG.plantShare; }
