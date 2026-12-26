# Surf forecast

A small static web app that shows the surf at each beach hour by hour, with a side view of the waves and a map of the swell and wind. It covers Sydney (Bondi, Tamarama, Bronte, Maroubra and Curl Curl), Baler and La Union in the Philippines (Urbiztondo, Monaliza Point, Carille, Bacnotan and Darigayos). Each region is a tab. The app opens on the last one picked, or Sydney the first time. More are added in one config file.

Plain HTML, CSS and ES modules. There is no build step and nothing to install.

## Run it

```
python -m http.server 8000
```

Open http://localhost:8000. Opening `index.html` straight from disk does not work, because browsers block modules on `file://`.

## Method

Each beach and hour goes through the same steps (`js/forecast.js`, constants in `TUNING`):

1. **Offshore inputs.** Wave height, period and direction are averaged over three wave models, and the lowest and highest are kept as the range. Wind is averaged over three weather models. Wave directions are averaged as unit vectors, and wind direction as full vectors, so a strong model outweighs a nearly calm one. When some wind models say offshore and others onshore, the app says so. A model that returns nothing is left out.
2. **Surf height.** Only the default model splits swell from wind waves reliably, so its two swells are scaled to the all-model average height. Using both matters in Sydney, where a south groundswell and a north-east swell often run together. Each is then multiplied by exposure: the square root of the cosine of the angle between the swell and the way the beach faces. At points and reefs on a headland (`catchesWrap`) only half that angle counts, because the seabed curves round to meet the swell. Swell from outside the beach's window wraps around the headland, reduced: the value at the nearest edge fades by exp(-degrees / 25), and reaches zero past 60 degrees. Wind waves count at half height, and the parts are added by energy (as squares). The result is multiplied by the square root of period / 10, limited to 0.6-1.3.
3. **Wind.** The angle to the beach gives offshore (120 degrees or more), cross-shore or onshore (60 or less). A quarter of the gust excess is added to the speed, and both the rating and the wind label use that speed. An hour without wind data gets a height but no stars.
4. **Stars.** 5 x size x wind x period x tide, rounded to the nearest half. Each factor is between 0 and 1.
5. **Best window.** The best three daylight hours in a row, stretched over neighbours that score within 0.4 stars. Days under 1 star show "-".

The panel "How this is calculated" on each beach page shows every number for the chosen hour.

The rating was calibrated against a surfed morning at Sabang.

### Limits

- Surf height is an estimate. Sandbanks, reefs and local shelter are not in the models.
- Swell wrapping around headlands is a simple fade with angle, not a wave model, so heights at sheltered spots are rough.
- The Baler swell windows are inferred from the coastline. Spots marked `unverified` are not confirmed as surf spots.
- The Sydney and La Union facing angles and swell windows are measured from the OpenStreetMap coastline as straight lines past the headlands.
- All beaches in a region share one offshore wave point, so differences between them come only from facing and shelter.
- The forecast service uses one fixed time offset per request, so in the week before a daylight saving change the hours after the change are labelled an hour out.
- Tide comes from a coarse ocean model, relative to mean sea level. Do not navigate by it.

## Data

[Open-Meteo](https://open-meteo.com/) marine and weather APIs, free for non-commercial use and with no key. Models: Open-Meteo default, ECMWF WAM and NOAA GFS Wave for waves; Open-Meteo default, ECMWF IFS and NOAA GFS for wind.

Facing angles and swell windows for Sydney and La Union: map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.

The app makes two requests per region (one for waves, one for wind) and reuses them for 30 minutes. The last response is kept in the browser and shown with its time when there is no signal. The page itself still needs a connection to open, unless the browser has it cached.

## Add a beach

Add an entry to `SPOTS` in `js/spots.js`:

| Field | Meaning |
| --- | --- |
| `id` | Used in the link, for example `#sabang` |
| `region` | Id of an entry in `REGIONS` |
| `lat`, `lon` | The beach itself, used for wind |
| `facingDeg` | Compass direction you look when facing the sea |
| `swellWindow` | `[from, to]`, clockwise, swell directions that reach the beach. `[320, 60]` wraps through north |
| `breakType` | `beach`, `reef`, `point` or `river mouth` |
| `steepness` | `mellow`, `medium` or `steep`, for the board hint |
| `level` | `beginner`, `intermediate` or `advanced`, for the board hint |
| `tide`, `tideCare` | Preferred part of the tide range (0 low, 1 high), and how much a wrong tide hurts (0 to 1) |
| `shape` | `open` or `cove`, for the map drawing |
| `catchesWrap` | Optional, for a point or reef on a headland that picks up swell from the side |
| `marine` | Optional wave point, if the region's point does not suit |
| `unverified` | Optional. Tags the beach and sorts it last |

## Change the board

Each region names its board with `board`, an id in `BOARDS` in `js/spots.js`. Sydney uses the 6'4 Hypto Krypto soft top, Baler and La Union the 7'1 mid-length. The board drives the hint, the side view and its caption, not the stars.

A board has a `label`, a `short` name, its `lengthM`, the surf heights it suits (`goodFrom`, `goodTo`, `tooBig`), an optional `softTop`, and a `type`:

- `midlength`: steep spots get a warning above 1.2 m.
- `hybrid-short`: copes with steeper waves, so the warning starts at 1.8 m.

`RIDER` holds the height of the person in the side view.

## Add a region

Sydney and La Union were added this way:

1. **Pick a wave point** 5 to 10 km offshore. Ask the marine API for `wave_height` there with `models=best_match,ecmwf_wam025,ncep_gfswave025` and check that all three return numbers. Points close to shore are often empty.
2. **Add the region** to `REGIONS` in `js/spots.js`: `id`, `name`, `timezone` (an IANA name such as `Australia/Sydney`), `marine` and `board`. Tabs follow the order of this list, and the first is the default. A tab appears once the region has a beach. All times are shown in this time zone, whatever the phone is set to.
3. **Add the beaches** to `SPOTS`. Measure `facingDeg` square to the sand on a map. For `swellWindow`, take the directions with a clear line from the beach past the headlands.
4. **Check it**: add a case to the tests, and compare a day against a local report.

## Test

```
node test/forecast.test.mjs          # saved Sabang data and sanity cases
node test/forecast.test.mjs --live   # also fetches Sydney and La Union now and prints live tables
```
