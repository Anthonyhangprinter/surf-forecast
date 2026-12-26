// Beach configuration. Adding a beach or a region means adding entries here;
// no other file needs to change. See README.md for what each field does.
//
// All angles are compass degrees (0 = N, 90 = E, 180 = S, 270 = W).
// facingDeg    direction you look when you stand on the sand facing the sea
// swellWindow  [from, to] clockwise: swell directions that can reach the spot.
//              May wrap through north, e.g. [320, 60]. The Baler windows are
//              inferred from the shape of the coastline, not from a published source.
// tide         [lo, hi] preferred band as a fraction of the week's tide range
//              (0 = lowest tide, 1 = highest)
// tideCare     0..1, how much a wrong tide hurts (0 = not at all). Our judgement.
// breakType    'beach' | 'reef' | 'point' | 'river mouth'
// steepness    'mellow' | 'medium' | 'steep' (used by the board hint). Our judgement.
// level        'beginner' | 'intermediate' | 'advanced', used by the board hint
// shape        'open' | 'cove'               (only affects the map drawing)
// unverified   true when we could not confirm it as a surf spot: tagged in the
//              app and sorted after the confirmed ones

// Who the board hint and the scale figure are for. Surf heights in metres.
export const RIDER = {
  heightM: 1.75,
  board: {
    label: "7'1 mid-length",
    short: "7'1",
    lengthM: 2.16,
    goodFrom: 0.6, // below this it struggles to catch waves
    goodTo: 1.75, // above this the drop gets hard
    tooBig: 2.3,
  },
};

export const REGIONS = [
  {
    id: 'baler',
    name: 'Baler',
    timezone: 'Asia/Manila',
    // Offshore wave point. The model cell closest to shore is land-masked.
    marine: { lat: 15.76, lon: 121.65 },
  },
  {
    id: 'sydney',
    name: 'Sydney',
    timezone: 'Australia/Sydney',
    // One point for all five beaches, so they are compared on the same swell.
    marine: { lat: -33.9, lon: 151.35 },
  },
];

export const SPOTS = [
  {
    // Confidence: high.
    id: 'sabang',
    region: 'baler',
    name: 'Sabang Beach',
    lat: 15.763,
    lon: 121.5678,
    facingDeg: 57,
    swellWindow: [20, 110],
    breakType: 'beach',
    steepness: 'mellow',
    level: 'beginner',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'Sandy, beginner to intermediate, works on all tides. Season September to April. Watch for rips, rocks and storm debris.',
  },
  {
    // Confidence: medium.
    id: 'cemento',
    region: 'baler',
    name: 'Cemento Reef (Cobra Reef)',
    lat: 15.7628,
    lon: 121.593,
    facingDeg: 350,
    swellWindow: [320, 60],
    breakType: 'reef',
    steepness: 'steep',
    level: 'advanced',
    tide: [0.5, 1],
    tideCare: 0.8,
    shape: 'open',
    notes: 'Advanced surfers only, mid to high tide. Low tide is dangerous: the reef is sharp and shallow, with urchins.',
  },
  {
    // Confidence: low to medium on the coordinates.
    id: 'charlies',
    region: 'baler',
    name: "Charlie's Point",
    lat: 15.7705,
    lon: 121.5633,
    facingDeg: 65,
    swellWindow: [20, 110],
    breakType: 'river mouth',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0.25, 0.75],
    tideCare: 0.4,
    shape: 'open',
    notes: 'Lefts and rights, intermediate, best around mid tide. Strong rips.',
  },
  {
    // Confidence: low on the coordinates.
    id: 'lindys',
    region: 'baler',
    name: "Lindy's Point",
    lat: 15.7735,
    lon: 121.5618,
    facingDeg: 68,
    swellWindow: [20, 110],
    breakType: 'river mouth',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'Left-hander, intermediate, works on all tides. Strong rips.',
  },
  {
    // Confidence: not confirmed as a surf spot. Position and angles from the map.
    id: 'diguisit',
    region: 'baler',
    name: 'Diguisit',
    lat: 15.7643,
    lon: 121.6,
    facingDeg: 0,
    swellWindow: [320, 60],
    breakType: 'reef',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0.5, 1],
    tideCare: 0.6,
    shape: 'open',
    unverified: true,
    notes: 'Rocky reef, mid to high tide. We could not confirm that people surf here.',
  },
  {
    // Confidence: not confirmed as a surf spot. Position and angles from the map.
    id: 'dicasalarin',
    region: 'baler',
    name: 'Dicasalarin Cove',
    lat: 15.7394,
    lon: 121.6345,
    facingDeg: 10,
    swellWindow: [340, 50],
    breakType: 'beach',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0, 1],
    tideCare: 0,
    shape: 'cove',
    unverified: true,
    notes: 'Sheltered cove. We could not confirm that people surf here.',
  },

  // Sydney positions, facing and swell windows are measured from the
  // OpenStreetMap coastline: facing is square to the sand, and the window is
  // where at least half the beach has a clear line past the headlands.
  {
    // Confidence: high on position and facing, medium on the window.
    id: 'bondi',
    region: 'sydney',
    name: 'Bondi Beach',
    lat: -33.8913,
    lon: 151.2781,
    facingDeg: 150,
    swellWindow: [112, 187],
    breakType: 'beach',
    steepness: 'medium',
    level: 'beginner',
    tide: [0, 1],
    tideCare: 0,
    shape: 'cove',
    notes: 'Beginner at the north end, intermediate at the south, all tides. The south end is sheltered from south wind but has a strong rip, the Backpackers\' Express. Crowded.',
  },
  {
    // Confidence: high on position and facing, medium on the window.
    id: 'tamarama',
    region: 'sydney',
    name: 'Tamarama',
    lat: -33.9004,
    lon: 151.2707,
    facingDeg: 140,
    swellWindow: [63, 177],
    breakType: 'beach',
    steepness: 'steep',
    level: 'intermediate',
    tide: [0.25, 0.75],
    tideCare: 0.4,
    shape: 'cove',
    notes: 'Small cove with a shore break and rock reefs, intermediate to advanced, best around mid tide. Strong rips.',
  },
  {
    // Confidence: high on position and facing, medium on the window, low on the tide.
    id: 'bronte',
    region: 'sydney',
    name: 'Bronte',
    lat: -33.9036,
    lon: 151.2688,
    facingDeg: 100,
    swellWindow: [52, 168],
    breakType: 'beach',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0.25, 0.75],
    tideCare: 0.3,
    shape: 'cove',
    notes: 'Beach break with a reef at the south end, intermediate, best around mid tide. Strong rip at the south end, the Bronte Express, and rocks.',
  },
  {
    // Confidence: high on position and facing, medium on the window.
    id: 'maroubra',
    region: 'sydney',
    name: 'Maroubra',
    lat: -33.9495,
    lon: 151.2572,
    facingDeg: 100,
    swellWindow: [40, 175], // coastline sightline gives 147; widened because Maroubra is known locally to take south swell (north end)
    breakType: 'beach',
    steepness: 'medium',
    level: 'beginner',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'Long, consistent beach break for all levels and all tides. Watch for rips.',
  },
  {
    // Confidence: high on position and facing, medium on the window.
    id: 'curlcurl',
    region: 'sydney',
    name: 'Curl Curl',
    lat: -33.7704,
    lon: 151.2953,
    facingDeg: 127,
    swellWindow: [57, 166],
    breakType: 'beach',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'Consistent beach break with peaks at both ends, intermediate, all tides. Watch for rips.',
  },
];

export const spotById = (id) => SPOTS.find((s) => s.id === id);
export const regionById = (id) => REGIONS.find((r) => r.id === id);
export const spotsIn = (regionId) => SPOTS.filter((s) => s.region === regionId);
export const activeRegions = () => REGIONS.filter((r) => spotsIn(r.id).length);
