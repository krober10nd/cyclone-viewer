# Observations

`assess`, `compare`, `adjust` and `view` take measurements from stations, airports and satellites. The method and its
evidence are in [Adjusting hurricane tracks to observations](adjusting-to-observations.pdf).

```
node src/cli/cyclone.ts assess TRACK --stations buoys.csv --airports reports.csv --satellites fixes.dat
node src/cli/cyclone.ts compare TRACK --stations buoys.csv --satellites fixes.dat
node src/cli/cyclone.ts adjust TRACK --stations buoys.csv --satellites fixes.dat --out adjusted.dat --report changes.csv
```

`adjust` writes nothing if the check on omitted sources does not support it. `--insist`
overrides that, and `--keep-max-wind` leaves the maximum wind alone.

`--vortex generalized` uses ADCIRC's Generalized Asymmetric Holland Model. It adjusts the
wind radii in each quadrant instead of the radius of maximum winds, and takes 10 to 25
seconds instead of one.

**The adjusted maximum wind suits the chosen vortex. It is not an estimate of
intensity, and a lower wind also lowers the surge.** Run both tracks before choosing one.

## First judgment

`assess`, and the list in the viewer, compare each observation with the original track, and
divide the difference by what the errors of both explain.

| Judgment | Meaning |
|---|---|
| Agrees | Below 2 standard deviations |
| Look | From 2, or a few doubtful readings, or a steady difference |
| Doubtful | From 3.5, or a reading that stands alone between its neighbors. A source is doubtful if 30 percent of its readings are |

**Nothing is discarded by itself,** because a good observation looks doubtful where the track
is wrong. `--discard 41004` leaves out a source, and `--discard 41004@2019-09-05T12:00` one
reading. The option can be repeated. Satellite sources are named as `assess` prints them, in
quotation marks.

## Station table

Comma-separated, one row for each reading. Needs `station`, `latitude`, `longitude` and
`datetime_utc`, and pressure, wind or both.

| Column | Meaning |
|---|---|
| `sea_level_pressure_hpa` | Pressure at sea level |
| `wind_speed_mps` or `wind_speed_kt` | Average wind at the instrument, as measured |
| `wind_from_direction_deg` | Direction the wind comes from. Needed with wind |
| `gust_mps` or `gust_kt` | Used only to find records that stopped |
| `anemometer_height_m` | Height of the instrument above the sea. Without it, or `--anemometer-height`, wind is not used |

- Give averages of 1 to 10 minutes at a stated time, not the highest wind of an hour.
- Leave wind blank for stations on land. The height correction is for open sea. Airports have
  a file of their own.
- Single bad values are left out and listed. A file that would need guessing is refused.

## Airport weather reports

Aviation routine weather reports (METAR), in the table that the
[Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml) gives.
Ask for wind direction, wind speed in knots, gusts and sea level pressure, for latitude and
longitude, and for Coordinated Universal Time. Leave missing values as M.

Their pressure is used. **Their wind is shown but not fitted,** because wind over land is
weaker than the wind over the sea that the vortex gives.

## Satellite fixes

A fix file (f-deck) in the format of the
[Automated Tropical Cyclone Forecasting system](https://science.nrlmry.navy.mil/atcf/docs/database/new/newfdeck.txt).
Files can be joined by putting one after another.

| Type | Sensor | Used | Where to get fix files |
|---|---|---|---|
| `SEN1`, `RS2`, `RCM`, `SAR` | Radar imagers, 3 km | All radii, maximum wind and its radius | [Center for Satellite Applications and Research](https://www.star.nesdis.noaa.gov/socd/mecb/sar/sarwinds_tropical.php), the link named ATCF of each pass |
| `ASCT`, `OSCT`, `QSCT`, `ERS2` | Scatterometers | 34-knot radii | [University Corporation for Atmospheric Research](https://hurricanes.ral.ucar.edu/repository/data/fdecks_open/) |
| `SMAP`, `AMSR`, `WSAT` | Radiometers, 35 to 40 km | All radii. Maximum wind if the eye is large enough | [Remote Sensing Systems](https://remss.com/tropical-cyclones/tc-winds/) |
| `SMOS` | Radiometer, 43 km | As above | [European Space Agency](https://earth.esa.int/eogateway/catalog/smos-tropical-cyclone-wind-radii-fixes-wrf) |

Radar and the Advanced Scatterometer (`ASCT`) were tried with real files. The four
radiometers were not: no file could be reached, and their type codes, apart from `SMOS`,
are taken from use elsewhere. Check the first file you get with `compare`.

Every other type is left out and listed. Zero radii, radii cut off by land or the edge of a
pass, and radii marked as poor are ignored.

## Infrared images

`imagery TRACK --out infrared.json` downloads cloud top temperatures around the storm from the
[GridSat-B1 archive](https://www.ncei.noaa.gov/products/gridded-geostationary-brightness-temperature),
every 3 hours since 1980. `view --infrared infrared.json` shows them in the gray shades of the
Dvorak technique. They are a picture only, and are never fitted. **The download was tried
against the archive's answer format, not from this command on a real connection.**

## Settings

Expected errors and limits are in `DEFAULT_SETTINGS`, in `src/core/observations/compare.ts`.
They are first guesses. The library takes others as `settings`.
