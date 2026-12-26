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
// reef         true when a point breaks over reef ('reef' spots do not need it)
// catchesWrap  true for points and reefs on a headland, where the seabed curves
//              round to meet the swell, so an angled swell loses less height
// unverified   true when we could not confirm it as a surf spot: tagged in the
//              app and sorted after the confirmed ones

// The surfer: height for the side view, level for the rental picks
// ('beginner' | 'intermediate' | 'advanced').
export const RIDER = { heightM: 1.75, level: 'intermediate' };

// Boards the hint can judge; each region names the one ridden there.
// Surf heights in metres. `type` sets how the board copes with steep waves
// (see BOARD_TYPES in forecast.js).
export const BOARDS = {
  midlength71: {
    type: 'midlength',
    label: "7'1 mid-length",
    short: "7'1",
    lengthM: 2.16,
    goodFrom: 0.6, // below this it struggles to catch waves
    goodTo: 1.75, // above this the drop gets hard
    tooBig: 2.3,
  },
  hypto64: {
    type: 'hybrid-short',
    label: "6'4 Hypto Krypto soft top (45 L)",
    short: "6'4",
    lengthM: 1.93,
    softTop: true,
    goodFrom: 0.7, // shorter, but 45 L still catches small waves
    goodTo: 2,
    tooBig: 2.6,
  },
};

// rents: true where the board is rented, so the app leads with a rental pick.
// Where it is false, the region's own `board` leads and the rental is a footnote.
// Tabs appear in this order. The first one opens until another has been picked.
export const REGIONS = [
  {
    id: 'sydney',
    name: 'Sydney',
    timezone: 'Australia/Sydney',
    // One point for all five beaches, so they are compared on the same swell.
    marine: { lat: -33.9, lon: 151.35 },
    board: 'hypto64',
    rents: false,
  },
  {
    id: 'baler',
    name: 'Baler',
    timezone: 'Asia/Manila',
    // Offshore wave point. The model cell closest to shore is land-masked.
    marine: { lat: 15.76, lon: 121.65 },
    board: 'midlength71',
    rents: true,
  },
  {
    id: 'launion',
    name: 'La Union',
    timezone: 'Asia/Manila',
    marine: { lat: 16.66, lon: 120.2 },
    board: 'midlength71',
    rents: true,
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

  // La Union positions, facing and windows are measured from the OpenStreetMap
  // coastline in the same way as Sydney. Tide bands are our judgement.
  {
    // Confidence: high on position and facing.
    id: 'urbiztondo',
    region: 'launion',
    name: 'Urbiztondo Beach',
    lat: 16.6573,
    lon: 120.3198,
    facingDeg: 303,
    swellWindow: [228, 2],
    breakType: 'beach',
    steepness: 'mellow',
    level: 'beginner',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'The main San Juan beach break: sandy, beginner friendly and busy, with surf schools along the sand. Best October to March on north swell, with some south-west swell July to September.',
  },
  {
    // Confidence: high as a break, medium on the exact position of the reef.
    id: 'monaliza',
    region: 'launion',
    name: 'Monaliza Point',
    lat: 16.6614,
    lon: 120.3218,
    facingDeg: 305,
    swellWindow: [228, 2],
    breakType: 'point',
    steepness: 'medium',
    level: 'advanced',
    tide: [0.4, 1],
    tideCare: 0.6,
    shape: 'open',
    reef: true,
    catchesWrap: true,
    notes: 'Right-hander over reef just north of Urbiztondo, advanced. Best October to March on north swell. Shallow at low tide, submerged rocks, crowded.',
  },
  {
    // Confidence: high as a break, low to medium on position (taken as the headland at Carlatan).
    id: 'carille',
    region: 'launion',
    name: 'Carille (Jesus Point)',
    lat: 16.6398,
    lon: 120.307,
    facingDeg: 265,
    swellWindow: [238, 7],
    breakType: 'point',
    steepness: 'medium',
    level: 'advanced',
    tide: [0.4, 1],
    tideCare: 0.5,
    shape: 'open',
    reef: true,
    catchesWrap: true,
    notes: 'Long right-hand point in San Fernando, south of Urbiztondo, advanced. Needs a bigger north swell. Sharp reef, and guides warn about water quality.',
  },
  {
    // Confidence: medium. The surfed stretch is at Quirino, by the cement plant.
    id: 'bacnotan',
    region: 'launion',
    name: 'Bacnotan (Quirino)',
    lat: 16.7572,
    lon: 120.3362,
    facingDeg: 274,
    swellWindow: [205, 335],
    breakType: 'beach',
    steepness: 'medium',
    level: 'intermediate',
    tide: [0, 1],
    tideCare: 0,
    shape: 'open',
    notes: 'Quieter sandy beach break with longer rides, best October to April on north swell. Strong currents and no lifeguards.',
  },
  {
    // Confidence: low. Two short guide entries that disagree on the season; position is the headland.
    id: 'darigayos',
    region: 'launion',
    name: 'Darigayos (Luna)',
    lat: 16.8233,
    lon: 120.333,
    facingDeg: 261,
    swellWindow: [210, 355],
    breakType: 'reef',
    steepness: 'steep',
    level: 'intermediate',
    tide: [0.4, 1],
    tideCare: 0.5,
    shape: 'open',
    catchesWrap: true,
    unverified: true,
    notes: 'Right-hander over reef, intermediate and up, often reached by boat. Guides disagree on whether north or south swell is best. Rocks and seaweed.',
  },
];

export const spotById = (id) => SPOTS.find((s) => s.id === id);
export const regionById = (id) => REGIONS.find((r) => r.id === id);
export const spotsIn = (regionId) => SPOTS.filter((s) => s.region === regionId);
export const activeRegions = () => REGIONS.filter((r) => spotsIn(r.id).length);
export const boardFor = (spot) => BOARDS[regionById(spot.region).board];
