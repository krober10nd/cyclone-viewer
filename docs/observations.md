# Observations

`compare` and `adjust` take measurements from stations, satellites, or both. The method and its
evidence are in [Adjusting hurricane tracks to observations](adjusting-to-observations.pdf).

```
node src/cli/cyclone.ts compare TRACK --stations buoys.csv --satellites fixes.dat
node src/cli/cyclone.ts adjust TRACK --stations buoys.csv --satellites fixes.dat --out adjusted.dat --report changes.csv
```

`adjust` writes nothing if the check on omitted sources does not support it. `--insist`
overrides that, and `--keep-max-wind` leaves the maximum wind alone.

**The adjusted maximum wind suits ADCIRC's symmetric vortex. It is not an estimate of
intensity, and a lower wind also lowers the surge.** Run both tracks before choosing one.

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
- Leave wind blank for stations on land. The height correction is for open sea.
- Single bad values are left out and listed. A file that would need guessing is refused.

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

## Settings

Expected errors and limits are in `DEFAULT_SETTINGS`, in `src/core/observations/compare.ts`.
They are first guesses. The library takes others as `settings`.
