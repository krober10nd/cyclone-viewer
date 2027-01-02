"""Draws the figures of adjusting-to-observations.pdf from the output of scripts/adjustment_cases.ts.

    node scripts/adjustment_cases.ts > cases.json
    python3 docs/adjusting/figures.py cases.json
"""
import datetime as dt, json, os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt, matplotlib.dates as md

d = json.load(open(sys.argv[1])); here = os.path.dirname(os.path.abspath(__file__))
INK, MUTED, GRID, BLUE, ORANGE = '#191919', '#666666', '#e4e4e4', '#257de0', '#f47230'
GREEN = '#0b8a62'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 8.5, 'text.color': INK, 'axes.labelcolor': MUTED, 'xtick.color': MUTED, 'ytick.color': MUTED,
                     'axes.edgecolor': GRID, 'axes.spines.top': False, 'axes.spines.right': False, 'axes.grid': True, 'grid.color': GRID, 'grid.linewidth': .6, 'pdf.fonttype': 42})
day = lambda t: dt.datetime.fromtimestamp(t / 1000, dt.timezone.utc)

s = d['dorian-2019']['series']
fig, ax = plt.subplots(2, 3, figsize=(7, 3.9), sharey='row', sharex=True)
for c, name in enumerate(('41004', '41013', '41025')):
    r = s[name]; t = [day(x['time']) for x in r]
    for row, (key, k) in enumerate((('pressure', 0), ('wind', 1))):
        a = ax[row, c]
        for i, color, style, name2 in ((0, ORANGE, '-', 'Official track, symmetric'), (1, BLUE, '-', 'Adjusted, symmetric'), (3, GREEN, (0, (4, 1.5)), 'Adjusted, generalized')):
            a.plot(t, [x['calculated'][i][k] for x in r], color=color, lw=1.8, ls=style, label=name2)
        p = [(u, x[key]) for u, x in zip(t, r) if x[key] is not None]
        a.plot(*zip(*p), 'o', ms=3.2, color=INK, mec='white', mew=.4, label='Measured', zorder=3)
    ax[0, c].set_title(f'Buoy {name}', fontsize=9, loc='left', color=INK)
    ax[1, c].xaxis.set_major_locator(md.HourLocator(byhour=(0, 12))); ax[1, c].xaxis.set_major_formatter(md.DateFormatter('%H:%M\n%-d Sep'))
ax[0, 0].set_ylabel('Pressure, hPa'); ax[1, 0].set_ylabel('Wind at 10 m, m/s'); ax[1, 0].set_ylim(0)
h, l = ax[0, 0].get_legend_handles_labels(); fig.legend([h[3], *h[:3]], [l[3], *l[:3]], loc='upper center', ncol=4, frameon=False, bbox_to_anchor=(.5, 1.0))
fig.tight_layout(rect=(0, 0, 1, .94)); fig.savefig(f'{here}/dorian.pdf'); fig.savefig('/tmp/dorian.png', dpi=130)

P = d['profiles']
fig, ax = plt.subplots(1, 4, figsize=(7, 2.35), sharey=True, sharex=True)
for q, name in enumerate(('Northeast', 'Southeast', 'Southwest', 'Northwest')):
    a = ax[q]; a.plot(*zip(*P['profiles'][0][q]), color=ORANGE, lw=1.8, label='Symmetric vortex')
    a.plot(*zip(*P['profiles'][1][q]), color=GREEN, lw=1.8, ls=(0, (4, 1.5)), label='Generalized vortex')
    pts = [(v['radiusM'] / 1852, v['thresholdKt']) for p in P['passes'] for v in p['values'] if v['kind'] == 'radius' and v['quadrant'] == q]
    a.plot(*zip(*pts), 'o', ms=5, color=INK, mec='white', mew=.6, label='Radar wind radius', zorder=3)
    a.set_title(name, fontsize=9, loc='left', color=INK); a.set_xlim(0, 150); a.set_ylim(0, 130); a.set_xticks((0, 50, 100, 150))
ax[0].set_ylabel('Strongest wind, knots'); fig.supxlabel('Distance from the center, nautical miles', fontsize=8.5, color=MUTED, y=.03)
h, l = ax[0].get_legend_handles_labels(); fig.legend(h, l, loc='upper center', ncol=3, frameon=False, bbox_to_anchor=(.5, 1.03))
fig.tight_layout(rect=(0, .03, 1, .93)); fig.savefig(f'{here}/helene.pdf'); fig.savefig('/tmp/helene.png', dpi=130)
