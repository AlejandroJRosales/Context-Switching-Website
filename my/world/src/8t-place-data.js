// Finds a place, its heights and its map, from this device's saved copies where it can
import {
  FEATURES_VERSION, CITY_FILE_RADIUS
} from './1-config.js';
import {
  fmt
} from './2-core.js';
import {
  cityFileFor, geocode, fetchTerrain, fetchCityFile, featuresFrom, makeProjector, fetchBuildings
} from './3e-map-data.js';
import {
  steps, paint
} from './8m-load-steps.js';

export let storedPlace = localStorage.getItem('lastPlace') ? JSON.parse(localStorage.getItem('lastPlace')) : null;
let lastTerrain = null;

export const shortLabel = place => place.label.split(',').slice(0, 3).join(',').trim();

export async function resolvePlace(query) {
  steps.current = 'address';
  // A suggested place carries its own coordinates, so it needs no geocoder
  const pick = cityFileFor(query);
  if (pick) {
    steps.done('address', 'Suggested place, no lookup needed.');
    return { place: { lat: pick.lat, lon: pick.lon, label: pick.label }, pick };
  }
  // The saved label is Nominatim's own, so submitting it again skips the geocoder
  if (storedPlace && storedPlace.v === FEATURES_VERSION && query.trim() === storedPlace.label) {
    steps.done('address', 'Saved place, no lookup needed.');
    return { place: { lat: storedPlace.lat, lon: storedPlace.lon, label: storedPlace.label }, pick };
  }
  steps.start('address', `Looking up "${query.trim()}"\u2026`);
  const place = await geocode(query);
  steps.done('address', `${shortLabel(place)} ` +
    `(${place.lat.toFixed(4)}, ${place.lon.toFixed(4)})`);
  return { place, pick };
}

// Resolves to null for flat ground
export function startTerrain(place, radius, wanted) {
  if (!wanted) {
    steps.off('terrain', 'Turned off; the ground stays flat.');
    return Promise.resolve(null);
  }
  const key = `${place.lat},${place.lon},${radius}`;
  const reused = lastTerrain && lastTerrain.key === key;
  steps.start('terrain', reused ? 'Reusing heights from the last load.' : undefined);
  const grid = reused ? Promise.resolve(lastTerrain.grid) : fetchTerrain(place.lat, place.lon, radius, d => steps.note('terrain', d));
  return grid.then(g => {
    if (g) {
      lastTerrain = { key, grid: g };
      steps.done('terrain', `${g.tiles} tiles, ground from ${g.min.toFixed(1)} to ` +
        `${g.max.toFixed(1)} m around the start, sampled every ${g.step} m.`);
    } else {
      const why = steps.rows.terrain.querySelector('.detail').textContent;
      steps.off('terrain', `${why} Unavailable; the ground stays flat.`);
    }
    return g;
  }).catch(() => { steps.off('terrain', 'Unavailable; the ground stays flat.'); return null; });
}

function cachedFeatures(place, wantedRadius) {
  // Entries saved without `want` were Medium
  const fits = storedPlace && (storedPlace.want ?? 500) === wantedRadius && place.label === storedPlace.label &&
    storedPlace.v === FEATURES_VERSION;
  return fits ? localStorage.getItem('lastFeatures') : null;
}

function cacheFeatures(place, radius, wantedRadius, features) {
  try {
    storedPlace = { label: place.label, lat: place.lat, lon: place.lon, radius, want: wantedRadius, v: FEATURES_VERSION };
    localStorage.setItem('lastPlace', JSON.stringify(storedPlace));
    localStorage.setItem('lastFeatures', JSON.stringify(features));
  } catch (e) {
    // Over quota, so nothing is cached for next time
    localStorage.removeItem('lastFeatures');
    storedPlace = null;
  }
}

// This site's own file or the device cache first, so the public map servers are asked last
export async function loadFeatures(place, pick, ladder) {
  steps.current = 'map';
  const cityFile = pick && ladder[0] === CITY_FILE_RADIUS ? pick.file : null;
  let hosted = null;
  if (cityFile) {
    steps.start('map', `Looking for ${cityFile} on this site\u2026`);
    hosted = await fetchCityFile(cityFile);
  }
  const cached = hosted ? null : cachedFeatures(place, ladder[0]);
  let features, radius;
  if (cached) {
    radius = storedPlace.radius;
    steps.done('map', `Loaded from this device's cache (${radius} m radius).`);
    steps.current = 'sort';
    steps.start('sort', 'Reading the cached features\u2026');
    await paint();
    features = JSON.parse(cached);
  } else {
    const map = await fetchMap(place, cityFile, hosted, ladder);
    radius = map.radius;
    steps.current = 'sort';
    steps.start('sort');
    await paint();
    features = featuresFrom(map.json, makeProjector(place.lat, place.lon));
    cacheFeatures(place, radius, ladder[0], features);
  }
  steps.done('sort', `${fmt(features.buildings.length)} buildings, ${fmt(features.roads.length)} roads and paths, ` +
    `${fmt(features.trees.length)} trees, ${fmt(features.places.length)} places.`);
  return { features, radius };
}

async function fetchMap(place, cityFile, hosted, ladder) {
  if (hosted) {
    steps.done('map', `${fmt(hosted.elements.length)} map elements within ${CITY_FILE_RADIUS} m, from ${cityFile} on this site.`);
    return { json: hosted, radius: CITY_FILE_RADIUS };
  }
  if (!cityFile) steps.start('map');
  const map = await fetchBuildings(place.lat, place.lon, ladder, msg => steps.note('map',
    cityFile ? `${cityFile} is not on this site. ${msg}` : msg));
  steps.done('map', `${fmt((map.json.elements || []).length)} map elements within ${map.radius} m.`);
  return map;
}
