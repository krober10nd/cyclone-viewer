# Spec Delta

## ADDED Requirements

### Requirement: A run can be prepared in the viewer
The viewer SHALL open a mesh and a fort.15, show the edge of the mesh on the globe, show the dates and ramps it chose with the reasons, let the user change each, and save the files for the original or the adjusted track.

#### Scenario: Prepare a run in the page
- **WHEN** the example mesh and fort.15 are in the page with Dorian, and the third step is opened
- **THEN** it shows the same dates as the command line, and a button for each file
- **AND** when the buffer is emptied and the spin-up set to 20 days, the run starts 20 days before the storm
