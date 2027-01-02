/** Makes the files of a storm surge run from a track, a mesh and a control file that already works with it. */
import type { Track } from '../track.ts';
import { MS_PER_HOUR } from '../units.ts';
import type { Vortex } from '../validate.ts';
import { ControlError, editControl, readControl, type ControlChange, type ControlEdit } from './control.ts';
import { exportGeneralizedForcing } from './export-generalized.ts';
import type { RunPeriod } from './forcing.ts';
import type { Mesh } from './mesh.ts';
import { planRun, type PlanOptions, type RunPlan } from './plan.ts';
import { exportSymmetricForcing } from './symmetric.ts';

export interface SimulationOptions extends PlanOptions {
  /**
   * One run from the cold start to the end. Or two: a spin-up that writes a hot start file, and the storm
   * from there, which can be repeated with other tracks.
   */
  readonly runs?: 'one' | 'two';
}

export interface SimulationFile {
  /** With its folder, if there are two runs. */
  readonly name: string;
  readonly text: string;
}

export interface Simulation {
  readonly plan: RunPlan;
  readonly files: readonly SimulationFile[];
  /** In fort.15: of the only run, or of the run with the storm. */
  readonly changes: readonly ControlChange[];
  readonly notices: readonly string[];
  /** The hot start file that the first run writes and the second reads. */
  readonly hotStart: string | null;
}

export const SPIN_UP = '1-spin-up';
export const STORM = '2-storm';

export function prepareSimulation(track: Track, mesh: Mesh, controlText: string, options: SimulationOptions = {}): Simulation {
  const vortex: Vortex = options.vortex ?? 'symmetric';
  const control = readControl(controlText, mesh);
  const plan = planRun(track, mesh, control, options);
  const two = options.runs === 'two' && plan.spinUpDays > 0;
  const { coldStart, stormStart, end } = plan;
  if (two && (3600 / control.timeStepS) % 1 > 1e-9 && (3600 / control.timeStepS) % 1 < 1 - 1e-9) {
    throw new ControlError(`the time step of ${control.timeStepS} s does not divide an hour, so the storm could not start exactly where the spin-up ends. Use one run`);
  }

  const write = (period: RunPeriod): { text: string; windLine: string; controlLine: string | null; lastFix: number; notices: readonly string[] } => {
    const made = vortex === 'generalized' ? { controlLine: null, ...exportGeneralizedForcing(track, period) } : exportSymmetricForcing(track, period);
    return { ...made, lastFix: made.fixes.at(-1)!.time, notices: made.notices.map((n) => n.message) };
  };
  const whole = write({ coldStart, start: stormStart, end });
  // The symmetric vortex reads dates. The generalized one counts hours from where the run starts, also from a hot start.
  const hot = two && vortex === 'generalized' ? write({ start: stormStart, end }) : whole;

  const days = (time: number): number => (time - coldStart) / (24 * MS_PER_HOUR);
  const edit: Omit<ControlEdit, 'part'> = {
    coldStart,
    stormStartDays: days(stormStart),
    runDays: days(end),
    end,
    wind: vortex === 'generalized' ? 20 : 8,
    windLine: whole.windLine,
    controlLine: whole.controlLine,
    tideRampDays: plan.tideRampDays,
    windRampDays: plan.windRampDays,
    endsWithTrack: whole.lastFix <= end,
  };
  const main = editControl(control, { ...edit, part: two ? 'storm' : 'whole' });
  const files: SimulationFile[] = two
    ? [
        { name: `${SPIN_UP}/fort.15`, text: editControl(control, { ...edit, part: 'spin-up' }).text },
        { name: `${SPIN_UP}/fort.22`, text: whole.text },
        { name: `${STORM}/fort.15`, text: main.text },
        { name: `${STORM}/fort.22`, text: hot.text },
      ]
    : [{ name: 'fort.15', text: main.text }, { name: 'fort.22', text: whole.text }];
  // What was written must read as a control file for the same mesh.
  for (const f of files) if (f.name.endsWith('fort.15')) readControl(f.text, mesh);

  const notices = [...plan.notices, ...whole.notices];
  const cold = new Date(coldStart).toISOString().slice(0, 16).replace('T', ' ');
  if (main.unknownTides.length > 0) notices.push(`nodal factors and arguments of ${main.unknownTides.join(', ')} were left as they were, because the constituent is not known here. Update them for a start at ${cold}`);
  if (control.rivers === 'fort.20') notices.push(`river flow comes from fort.20, whose first value must be for ${cold}`);
  if (control.levelsFromFile) notices.push(`water levels at the open boundary come from fort.19, whose first value must be for ${cold}`);
  if (control.waves > 0) notices.push('waves are coupled. The dates in the wave model\'s own control file must be changed too');
  if (control.wind === 0) notices.push('your fort.15 had no wind, so output of wind and pressure was added and is off. Set NOUTGW and its times to see it');
  if (control.values['NFREQ']![0]! > 0 && control.values['NHASE']!.some((v) => v !== 0)) {
    notices.push('harmonic analysis is on. Its times, THAS and THAF, were left as they were, and would include the storm');
  }
  return { plan, files, changes: main.changes, notices, hotStart: two ? `fort.67${control.netcdf ? '.nc' : ''}` : null };
}
