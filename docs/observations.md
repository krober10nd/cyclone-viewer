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

## Fitting to pressure or wind alone

`--fit-to pressure` uses only pressures. The wind then follows from the fitted pressure by the
gradient wind balance of the vortex, or stays the track's with `--keep-max-wind`.
`--fit-to wind` uses only winds, and central pressure stays the track's. Either way, the other
quantity is still compared, as an independent check.

Whether wind may be had from pressure is debated. For it: barometers are more reliable than
anemometers in high seas, and one pressure tells of the whole storm. Against it: it is right only
as far as the vortex's pressure profile is, and it knows nothing of friction or of a storm that is
changing. Errors at sources that were left out, with the symmetric vortex, buoys and satellite
passes. Bold numbers were never seen by the fit:

| Storm | Track as it was | Both | Pressure only | Pressure only, maximum wind kept | Wind only |
|---|---|---|---|---|---|
| Dorian 2019 | 5.3 hPa, 14.0 kt | 2.4, 11.6 | 2.4, **10.6** | 3.2, **14.5** | **3.7**, 12.6 |
| Ike 2008 | 5.6 hPa, 15.4 kt | 4.3, 10.0 | 5.5, **12.7** | 5.3, **16.4** | **5.5**, 12.6 |
| Helene 2024 | 8.5 hPa, 10.3 kt | 8.4, 9.7 | 7.9, **10.7** | 7.9, **10.4** | **8.5**, 10.7 |

Wind from pressure beat the track's wind in two of three storms. Keeping the track's maximum
wind while fitting its pressure was worse in all three. Three storms settle nothing.

## The generalized vortex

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
| `wind_averaging_minutes` | Minutes that the wind is averaged over. Shown, and used with the next column |
| `wind_highest_within_minutes` | 10 if the wind is the highest such average within 10 minutes. Blank for a mean at a stated time |
| `anemometer_height_m` | Height of the instrument above the sea. Without it, or `--anemometer-height`, wind is not used |

- Give averages of 1 to 10 minutes at a stated time, or the highest within 10 minutes with the
  column above. Not the highest wind of an hour.
- Leave wind blank for stations on land. The height correction is for open sea. Airports have
  a file of their own.
- Single bad values are left out and listed. A file that would need guessing is refused.

## From a measured wind to one that can be compared

The vortices give a 10-minute mean at 10 m over the sea. Each step is shown in the viewer when
you click a station.

1. **Height.** The logarithmic law over the open sea, with a roughness of 1 mm. From 5 m the
   factor is 1.08, and from 122 m it is 0.79.
2. **Averaging.** A mean at a stated time is not scaled, whether over 2, 8 or 10 minutes. All
   of them estimate the same mean wind, and shorter ones only scatter more. The **highest**
   average within 10 minutes is above the mean, and is divided by 1.05 for 1 minute, 1.02 for
   2 minutes and 1.23 for a gust of 3 seconds. Both rules are from the
   [World Meteorological Organization's guidance](https://www.systemsengineeringaustralia.com.au/download/WMO_TC_Wind_Averaging_27_Aug_2010.pdf)
   (Harper, Kepert and Ginger, 2010), for winds at sea.
3. **Satellites** report winds at 10 m. Radar winds stand for the highest 1-minute average, so the
   vortex's wind is divided by 0.8928, ADCIRC's own factor, before they are compared.

The National Data Buoy Center's buoys give [8-minute averages and its land stations 2-minute
ones](https://www.ndbc.noaa.gov/obsdes.shtml).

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
Dvorak technique. They are a picture only, and are never fitted.
[Dvorak imagery](dvorak-imagery.md) says how to use them. **The download was tried
against the archive's answer format, not from this command on a real connection.**

## Settings

Expected errors and limits are in `DEFAULT_SETTINGS`, in `src/core/observations/compare.ts`.
They are first guesses. The library takes others as `settings`.
