"""Calculates tests/reference/vortex.json from the text of ADCIRC's own source.

The statements of HollandGet, calcTranslationSpeed, calcInflowAngle and sphericalDistance are
taken from the Fortran files, turned into Python line by line, and run. Nothing is retyped, so a
mistake in our reading of the formula cannot be in the reference as well.

    python3 scripts/make_vortex_reference.py /path/to/adcirc   (commit 452678a)
"""
import json
import math
import re
import sys

root = sys.argv[1]
nws08 = open(f'{root}/src/nws08.F90').read()
vortex = open(f'{root}/wind/vortex.F').read()
constants = open(f'{root}/src/constants.F90').read()


def body(text, start, end):
    lines = text.split('\n')
    a = next(i for i, l in enumerate(lines) if re.search(start, l, re.I))
    b = next(i for i, l in enumerate(lines) if i > a and re.search(end, l, re.I))
    a += 1
    while re.match(r'^ {5}\S', lines[a]):  # The rest of a long argument list.
        a += 1
    return lines[a:b]


def translate(lines, fixed=False):
    """Turns the few kinds of Fortran statement used here into Python."""
    joined = []
    for line in lines:
        if fixed and (re.match(r'^[Cc*]', line) or not line.strip()):
            continue
        line = line.split('!')[0].rstrip()
        if not line.strip():
            continue
        if fixed and re.match(r'^ {5}\S', line):
            joined[-1] += ' ' + line[6:].strip()
        elif joined and joined[-1].endswith('&'):
            joined[-1] = joined[-1][:-1].rstrip() + ' ' + line.strip()
        else:
            joined.append(line.strip())
    out, depth = [], 0
    for s in joined:
        if re.match(r'(use|implicit|real|integer|logical|LOG_SCOPE\w*|call (?!calcTrans)|return)\b', s, re.I):
            continue
        s = re.sub(r'\b(DX|DY|THETA|RAD|V_r|PRESS|WVNX|WVNY|CORIF|ycoor|xcoor)\(I\)', r'\1', s, flags=re.I)
        s = re.sub(r'(\d\.?\d*)[dD]([-+]?\d+)', r'\1e\2', s).lower()
        s = s.replace('.eqv. .true.', '== True').replace('/=', '!=')
        s = re.sub(r'^if \((.*)\) then$', r'if \1:', s)
        s = re.sub(r'^else ?if \((.*)\) then$', r'elif \1:', s)
        if re.match(r'end (if|do|select)', s):
            depth -= 1
            continue
        if s.startswith('select case'):
            out.append('    ' * depth + 'case = ' + s[len('select case') :].strip())
            out.append('    ' * depth + 'if False: pass')
            depth += 1
            continue
        if s.startswith('case ('):
            out.append('    ' * (depth - 1) + f'elif case == {s[5:]}:')
            continue
        if s.startswith('do i'):
            out.append('    ' * depth + 'if True:')
            depth += 1
            continue
        if s.startswith(('elif', 'else')):
            out.append('    ' * (depth - 1) + s + (':' if s == 'else' else ''))
            continue
        one = re.match(r'^if \((.*?)\) (\w+ = .*)$', s)
        if one and not s.endswith(':'):
            s = f'if {one.group(1)}: {one.group(2)}'
        call = re.match(r'^call calctranslationspeed\((.*)\)$', s)
        if call:
            s = f'transspdx, transspdy = calctranslationspeed({call.group(1)})'
        out.append('    ' * depth + s)
        if s.endswith(':') and s.startswith('if'):
            depth += 1
    return out


def constant(name, text=constants):
    return float(re.search(rf'^\s*real\(8\).*::\s*{name}\s*=\s*([-\d.dDeE]+)', text, re.I | re.M).group(1).lower().replace('d', 'e'))


env = {
    'sqrt': math.sqrt, 'exp': math.exp, 'sin': math.sin, 'cos': math.cos, 'asin': math.asin, 'atan2': math.atan2,
    'abs': abs, 'min': min, 'max': max, 'sign': math.copysign, 'e': math.e, 'deg2rad': math.pi / 180,
    'rearth': constant('Rearth'), 'rhoair': constant('RhoAir'), 'prbckgrnd': constant('PRBCKGRND'),
    'one2ten': constant('one2ten'), 'rhowat0': 1.0, 'g': 1.0, 'bcalc_limited': 1, 'bcalc_exact': 2,
    # Defaults, from readNws08Namelist and NWS08INIT.
    'bcalcid': 1, 'thetalatdep': False, 'useinflow': False, 'windmultiplier': 1.0, 'backgroundwindfac': 1.0,
    'windspeed_averaging_minute': 1, 'backgroundwindmodelid': 1,
    'background_model_radialvelocityweighted': 1, 'background_model_lc12': 2,
}


def define(head, lines, result):
    code = head + '\n' + '\n'.join('    ' + l for l in lines) + f'\n    return {result}\n'
    exec(code, env)
    return code


code = [
    define('def sphericaldistance(dx, dy, y1, y2):',
           [re.sub(r'^sphericaldistance =', 'd =', l) for l in
            translate(body(open(f'{root}/src/global.F').read(), r'FUNCTION sphericalDistance\(', r'^\s*RETURN'), True)], 'd'),
    define('def calcinflowangle(rrad):', translate(body(nws08, r'pure function calcInflowAngle', r'end function calcInflowAngle')), 'inflowangle'),
    define('def calctranslationspeed(v_r, spd, tvx, tvy, lat, rrad, *out):',
           translate(body(nws08, r'subroutine calcTranslationSpeed', r'end subroutine calcTranslationSpeed')), 'transspdx, transspdy'),
    define('def uvtrans(latold, lonold, latnew, lonnew, told, tnew):',
           translate(body(vortex, r'SUBROUTINE uvtrans\(', r'END SUBROUTINE uvtrans'), True), 'utrans, vtrans'),
]
inner = body(nws08, r'^\s*! Calculate and limit central pressure deficit', r'^\s*PRESS\(I\) = PRESS\(I\)/\(RHOWAT0\*G\)')
# The helpers' outputs are passed as arguments in Fortran, so they need a value to begin with.
env.update(transspdx=0.0, transspdy=0.0)
code.append(define('def holland(lat, lon, cpress, spd, rmw, tvx, tvy, xcoor, ycoor, corif, bladj, non_cyclostrophic_part=0, transspdx=0, transspdy=0):',
                   translate(inner), 'wvnx, wvny, press'))


def run(fixes, hour, lat, lon, bladj=0.9):
    """fixes: hour, latitude, longitude, knots, hPa, nautical miles"""
    motion = [(0, 0)] + [env['uvtrans'](a[1], a[2], b[1], b[2], a[0] * 3600, b[0] * 3600) for a, b in zip(fixes, fixes[1:])]
    motion[0] = motion[1]
    i = next(k for k in range(1, len(fixes)) if hour <= fixes[k][0])
    w = (hour - fixes[i - 1][0]) / (fixes[i][0] - fixes[i - 1][0])
    mix = lambda k: fixes[i - 1][k] + w * (fixes[i][k] - fixes[i - 1][k])
    tv = [motion[i - 1][k] + w * (motion[i][k] - motion[i - 1][k]) for k in (0, 1)]
    f = 2 * constant('omega') * math.sin(math.radians(lat))
    u, v, p = env['holland'](mix(1), mix(2), mix(4) * 100, mix(3) * 1852 / 3600, mix(5) * 1.852, *tv, lon, lat, f, bladj)
    return {'eastMps': u, 'northMps': v, 'pressureHpa': p / 100}


north = [(0, 25.5, -88.0, 85, 946, 10), (6, 25.8, -88.9, 85, 952, 60), (12, 26.1, -90.0, 85, 954, 80), (18, 26.4, -91.1, 90, 954, 50)]
south = [(0, -15.0, 120.0, 100, 940, 20), (6, -15.6, 119.1, 110, 930, 15), (12, -16.4, 118.4, 60, 1000, 40)]
cases = []
for name, fixes in (('Gulf of Mexico', north), ('southern hemisphere', south)):
    for hour in (0, 2, 6, 7.5, 12):
        for east, up in ((0.1, 0), (0.3, 0.4), (-1.5, 0.2), (0.0, -0.9), (2.5, -2.5)):
            k = min(int(hour // 6), len(fixes) - 1)
            lat, lon = round(fixes[k][1] + up, 3), round(fixes[k][2] + east, 3)
            layer = 0.9 if east != 0.3 else 0.8
            cases.append({'track': name, 'hour': hour, 'latitudeDeg': lat, 'longitudeDeg': lon, 'boundaryLayerFactor': layer, **run(fixes, hour, lat, lon, layer)})
keys = ('hour', 'latitudeDeg', 'longitudeDeg', 'maxWindKt', 'centralPressureHpa', 'maxWindRadiusNm')
json.dump({
    'source': 'ADCIRC commit 452678a, src/nws08.F90, src/global.F and wind/vortex.F, by scripts/make_vortex_reference.py',
    'tracks': {'Gulf of Mexico': [dict(zip(keys, f)) for f in north], 'southern hemisphere': [dict(zip(keys, f)) for f in south]},
    'cases': cases,
}, open('tests/reference/vortex.json', 'w'), indent=1)
print(len(cases), 'cases')
if '--show' in sys.argv:
    print('\n'.join(code))
