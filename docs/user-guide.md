# User guide

From a storm's track to files for ADCIRC, in five steps. You need no model to follow it: the
example storm and a small mesh are in the repository.

**This is a hindcast tool.** It works with storms that have happened, and stops at the current
time. It makes no forecast and is not for warnings.

## Try it first

```
node src/cli/cyclone.ts view --out viewer.html
```

Open `viewer.html`. On the first opening a short dialog offers a demonstration with Hurricane
Dorian. It takes two minutes. The **?** button brings it back at any time.

![The first opening](images/welcome.png)

## 1. Collect your files

| You need | Where from |
|---|---|
| A track | Best track of the National Hurricane Center, or your own table |
| Buoys, stations | National Data Buoy Center. See [buoys in hurricanes](buoys-in-hurricanes.md) |
| Airports, satellite winds, infrared images | Optional. See [observations](observations.md) |
| The mesh, `fort.14`, and a `fort.15` that runs with it | Your model |

Drop them all on the page, in any order. It finds out what each one is.

## 2. Check the observations

![Time series at a buoy](images/series.png)

The list puts doubtful ones first. Click a station, and read from top to bottom:

- **The boxes show how the wind was made comparable.** Here 57 knots were measured at 5 m. Wind
  is stronger at 10 m, so it is multiplied by 1.08. It is an 8-minute mean, and is **not**
  scaled to 10 minutes: means over different periods estimate the same wind. Only a highest
  wind within a period is scaled. The last box is what the vortex is compared with.
- **The plot** has pressure, wind speed and wind direction: measured, before and after. Small
  gray marks are the wind as it was measured.
- **Click a point** to discard one reading, or use the *Discard* button for the whole station.

**Nothing is discarded for you.** A wrong track makes a good buoy look doubtful. Two neighbors
that disagree with the track in the same way are probably right.

Infrared images are for your judgment as well. [Dvorak imagery](dvorak-imagery.md) says what to
look for: whether the center sits in the eye, and whether the storm still has the shape that
the vortex assumes. They are never fitted.

## 3. Adjust the track

Choose the vortex that your model will use, and then what to fit:

| Fit to | Central pressure | Maximum wind | Use it when |
|---|---|---|---|
| Pressure and wind | fitted | fitted | Usually |
| Pressure only, wind follows | fitted | from pressure, by the balance of the vortex | You trust barometers and not anemometers, for example in high seas |
| Wind only, pressure stays | the track's | fitted | You have satellite winds and few barometers |

**Getting wind from pressure is debated.** Many analysts do it, because pressure is measured
well. But it holds only as far as the vortex does. So measured winds stay on the plot as an
independent check. In the three test storms, wind from pressure was better than the official
track's wind for Dorian and Ike, and not for Helene.

Press *Fit the track* and read the colored box:

- **Green:** observations that were left out of the fit improved too. Use it.
- **Red:** they did not. Keep the original track, or look at the observations again.

*Before*, *After* and *Change* at the top show the wind field. The adjusted maximum wind suits
the vortex. **It is not an estimate of intensity,** and a lower wind lowers the surge.

## 4. Prepare the run

![Dates, ramps and files for a run](images/run.png)

With a mesh and a `fort.15` open, the third step chooses the dates:

- **The track is clipped to your mesh.** The storm counts while its center is over the mesh or
  within 300 km. Change the buffer if your mesh is small or the storm is large.
- **The run starts earlier,** in calm air, so that tides can ramp up and settle.
- **The wind ramps up over half a day** before gales reach the water, if the track allows it.

Every date has its reason below it, and every field can be changed. Then save `fort.22` and
`fort.15`. Only the lines that depend on the storm are changed in your `fort.15`: wind, run
length, ramps, output times and the nodal factors of the tides. The page lists them.

To repeat the storm with several tracks, choose *two runs*. The tides then run once.

The same on the command line:

```
node src/cli/cyclone.ts adjust data/observations/dorian-2019-track.csv --stations data/observations/dorian-2019-buoys.csv --satellites data/observations/dorian-2019-fixes.dat --out dorian-adjusted.csv
node src/cli/cyclone.ts prepare data/observations/dorian-2019-track.csv --mesh data/example-mesh/fort.14 --control data/example-mesh/fort.15 --out dorian-run
```

**Run the original track too,** and compare the two surges. That shows what the adjustment is
worth to you.

## 5. Save, and come back later

*Save* writes a project: your files, what you discarded, your choices and the fit. The browser
also keeps your last work, and offers it when you open an empty viewer.

Buoy records are completed and best tracks revised for months after a storm. When that happens:

1. Open the project, and then the new file. Readings with the same station and time are
   replaced, and others are added.
2. The second step says what is new. Press *Fit again*.
3. It tells you whether **the new data changed the storm**: whether any value moved by more than
   its earlier uncertainty. If so, run the surge model again. If not, your earlier run stands.

## If something goes wrong

| You see | Do this |
|---|---|
| "the storm never comes within 300 km" | The mesh is for another area, or needs a wider buffer |
| "Does the mesh belong to this file?" | `fort.14` and `fort.15` are from different models |
| "34 knots are over the water … before the wind has ramped up" | Use a track that starts earlier, or a shorter ramp |
| "Left out 3 fixes after the current time" | The file has forecasts. They are not used |
| Winds of a station are gray | The height of its instrument is missing. Add `anemometer_height_m` |
| A track is refused as not fit | `check` explains each fault. See [track checks](checks.md) |

## Know the limits

- No file from this tool has been run in ADCIRC yet. They agree with its source code. Try a
  known storm first.
- The instrument heights of the example buoys are assumed.
- The example mesh is made up, and is only for learning.

More: [surge forcing](surge-forcing.md), [observations](observations.md),
[the method and its evidence](adjusting-to-observations.pdf).
