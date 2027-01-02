/** The guided demonstration: a few cards that point at the screen, with Hurricane Dorian. */

/** What a card may do to the page before it is shown. */
export type TourAction = 'overview' | 'station' | 'check' | 'fit' | 'change' | 'run' | 'save';

export interface TourStep {
  readonly action: TourAction;
  /** What it points at. */
  readonly target: string;
  readonly title: string;
  readonly text: string;
  readonly task?: string;
}

export const TOUR: readonly TourStep[] = [
  {
    action: 'overview',
    target: '#time',
    title: 'Hurricane Dorian, 6 September 2019',
    text: 'The barbs and colors are the wind that a surge model would get from the official track. Circles are buoys, and squares are airports, with the wind they measured.',
    task: 'Press play, or drag the globe.',
  },
  {
    action: 'station',
    target: '#plot',
    title: 'What a buoy measured',
    text: 'Dots were measured, and the dashed line is the vortex. Above the plot you see how the wind was brought from the height of the instrument to 10 m, and what its averaging period means.',
    task: 'Click another station on the map.',
  },
  {
    action: 'check',
    target: '#panelbody',
    title: 'Is an observation to be trusted?',
    text: 'Each one is judged against the official track. Yellow needs a look, and red is doubtful. Nothing is discarded for you.',
    task: 'Clear the box of a source to discard it. Set it again to take it back.',
  },
  {
    action: 'fit',
    target: '#panelbody',
    title: 'The track, fitted to the observations',
    text: 'Position, wind, pressure and size were adjusted together. Each source was also left out once, to see whether the fit predicts it. The colored box gives the answer.',
    task: 'Switch between Before and After at the top.',
  },
  {
    action: 'change',
    target: '#show',
    title: 'What changed',
    text: 'Blue is where the adjusted storm has less wind, and red where it has more. For Dorian the vortex only matches the measured pressure with weaker wind.',
  },
  {
    action: 'run',
    target: '#panelbody',
    title: 'Files for a surge run',
    text: 'With a mesh and its fort.15, the dates are chosen for you: calm air while tides ramp up, then the storm, clipped to the mesh. This small mesh is made up. Use your own for real work.',
  },
  {
    action: 'save',
    target: '#save',
    title: 'Save, and come back',
    text: 'A project keeps your files, choices and fit. When new observations arrive, open the project and then the new files. After the next fit you are told whether they changed the storm.',
  },
];
