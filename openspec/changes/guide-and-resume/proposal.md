# Guide the user, and let work be resumed

## Why

Three things were hard to see. How a measured wind becomes the wind that is compared. What the steps of the work are, for someone who opens the page for the first time. And that the tool looks back: it has no forecasts. Work also ended with the page, although buoys report and best tracks are revised for months after a storm, and the question is then whether that changes the storm enough to run the surge model again.

Analysts also differ on whether wind may be had from pressure. The tool should let them choose, and show how well each choice does.

## What changes

- The height and averaging period of each wind are read, and every step of its conversion is shown when a station is clicked. A mean at a fixed time is not scaled for its averaging period. Only the highest within a period is.
- The track can be fitted to pressure and wind, to pressure alone, or to wind alone. What is not fitted is an independent check.
- A project file holds files, choices and the last fit. New files add to it. The program says what is new, and after the next fit whether the storm changed by more than its earlier uncertainty.
- A dialog on the first opening, and a demonstration in seven cards with Hurricane Dorian.
- Fixes after the current time are left out, and the page says "Hindcast".

## Impact

- New capabilities: `observation-conversion`, `storm-updates`
- Changed: `storm-viewer`, `observation-adjustment`
- New columns in files of observations: `wind_averaging_minutes`, `wind_highest_within_minutes`
- Version 2.0.0
