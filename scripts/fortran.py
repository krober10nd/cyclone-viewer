"""Turns the fixed-form Fortran of ADCIRC's vortex code into Python and runs it.

It knows only the kinds of statement that code uses, and stops at any other. It exists so that
reference values come from ADCIRC's own text, where no Fortran compiler is at hand.
"""
import math
import re

import numpy as np


class Array:
    """An array with Fortran's indexes: from 1, or another lower bound, with inclusive slices."""

    def __init__(self, shape, kind, low=1):
        fill = {'i': 0, 'r': 0.0, 'l': False, 'c': ''}[kind]
        self.data = np.full(shape, fill, dtype={'i': int, 'r': float}.get(kind, object))
        self.kind, self.low = kind, low

    def _at(self, key):
        if key is Ellipsis:
            return key
        keys = key if isinstance(key, tuple) else (key,)
        out = []
        for k, size in zip(keys, self.data.shape, strict=True):
            if isinstance(k, slice):
                first = 0 if k.start is None else k.start - self.low
                last = size if k.stop is None else k.stop - self.low + 1
                assert 0 <= first and last <= size, (k, size)
                out.append(slice(first, last))
            else:
                assert self.low <= k < self.low + size, f'index {k} of {size}'
                out.append(int(k) - self.low)
        return tuple(out)

    def __getitem__(self, key):
        value = self.data[self._at(key)]
        return value.item() if isinstance(value, np.generic) else value

    def __setitem__(self, key, value):
        value = plain(value)
        if self.kind == 'i':
            value = np.trunc(value).astype(int) if isinstance(value, np.ndarray) else int(value)
        self.data[self._at(key)] = value


def plain(x):
    return x.data if isinstance(x, Array) else x


def both(one, many):
    return lambda x: many(plain(x)) if isinstance(plain(x), np.ndarray) else one(x)


def view(x, kind):
    """An array handed to a routine is indexed there from 1, and shares its content."""
    if isinstance(x, Array):
        return x
    out = Array((0,), kind)
    out.data = x
    return out


def where(mask, target, key, value):
    view, value = target.data[target._at(key)], plain(value)
    view[mask] = value[mask] if isinstance(value, np.ndarray) else (int(value) if target.kind == 'i' else value)


INTRINSICS = {
    'sqrt': math.sqrt, 'exp': math.exp, 'sin': math.sin, 'cos': math.cos, 'asin': math.asin, 'atan2': math.atan2,
    'abs': both(abs, np.abs), 'min': min, 'max': max, 'sign': math.copysign, 'real': both(float, lambda a: a.astype(float)),
    'nint': lambda x: int(math.floor(abs(x) + 0.5)) * (1 if x >= 0 else -1),
    'sum': lambda a: plain(a).sum().item(), 'count': lambda a: int(np.count_nonzero(plain(a))),
    'all': lambda a: bool(np.all(plain(a))), 'maxloc': lambda a, _dim: int(np.argmax(plain(a))) + 1,
    'trim': str.rstrip, 'Array': Array, 'where_': where, 'view_': view,
    'not_': both(lambda x: not x, lambda a: np.logical_not(a.astype(bool))),
}


def statements(text):
    """Joins continued lines, and drops comments."""
    out = []
    for raw in text.split('\n'):
        if not raw.strip() or raw[0] in 'Cc*!#':
            continue
        line, quote = '', None
        for c in raw:
            if quote is None and c == '!':
                break
            if c in '\'"':
                quote = None if quote == c else (quote or c)
            line += c
        if not line.strip():
            continue
        if re.match(r'^ {5}[^\s0]', line):
            out[-1] += ' ' + line[6:].strip()
        else:
            out.append(line.strip())
    return out


def split(text):
    """Divides at commas outside brackets and quotes."""
    parts, depth, quote, now = [], 0, None, ''
    for c in text:
        if c in '\'"':
            quote = None if quote == c else (quote or c)
        if quote is None:
            depth += (c in '([') - (c in ')]')
            if c == ',' and depth == 0:
                parts.append(now.strip())
                now = ''
                continue
        now += c
    return parts + [now.strip()] if now.strip() else parts


def closing(text, start):
    depth = 0
    for i in range(start, len(text)):
        depth += (text[i] == '(') - (text[i] == ')')
        if depth == 0:
            return i
    raise SyntaxError(text)


LOGICAL = [(r'\.eqv\.', '=='), (r'\.eq\.', '=='), (r'\.ne\.', '!='), (r'/=', '!='), (r'\.gt\.', '>'), (r'\.ge\.', '>='),
           (r'\.lt\.', '<'), (r'\.le\.', '<='), (r'\.and\.?', ' and '), (r'\.or\.', ' or '), (r'\.true\.', ' True '), (r'\.false\.', ' False ')]
DECLARED = re.compile(r'^(real|integer|logical|character)\b', re.I)


class Unit:
    """Names and routines of one Fortran module."""

    def __init__(self, given):
        self.env = {**INTRINSICS, **given}
        self.kinds = {}  # Arrays of the module, by name.
        self.outs = {}   # Scalar results of each routine, as positions among its arguments.

    def declare(self, line, arrays, names, local):
        """Notes the names of a declaration, and returns code that makes arrays of known size."""
        head, _, rest = line.partition('::')
        if not rest:
            head, rest = re.match(r'^(\w+(?:\s*\([^)]*\))?)\s+(.*)$', line).groups()
        head = head.lower()
        kind = {'r': 'r', 'i': 'i', 'l': 'l', 'c': 'c'}[head[0]]
        shared = re.search(r'dimension\s*\(', head)
        size = head[shared.end():closing(head, shared.end() - 1)] if shared else None
        made = []
        for item in split(rest):
            item, _, value = item.partition('=')
            m = re.match(r'^\s*(\w+)\s*(?:\((.*)\))?\s*$', item)
            name, own = m.group(1).lower(), m.group(2)
            names.add(name)
            shape = own or size
            if 'external' in head:
                continue
            if shape is not None:
                arrays[name] = kind
                if ':' not in shape or re.match(r'^\d+:\d+$', shape):
                    low, high = ('1', shape) if ':' not in shape else shape.split(':')
                    sizes = f'({high.lower()},)' if low == '1' else f'({high}-{low}+1,)'
                    made.append((name, f'Array({sizes}, {kind!r}, {low})'))
            elif value:
                made.append((name, self.expression(value, arrays)))
        return made

    def expression(self, text, arrays):
        parts = re.split(r'(\'[^\']*\'|"[^"]*")', text)
        for i in range(0, len(parts), 2):
            s = parts[i].lower()
            for old, new in LOGICAL:
                s = re.sub(old, new, s)
            s = re.sub(r'(\d\.?\d*)d([-+]?\d+)', r'\1e\2', s)
            parts[i] = s
        s = ''.join(parts)
        if (m := re.match(r'^\s*\.not\.\s*(.*)$', s)):
            return f'not_({self.expression(m.group(1), arrays)})'
        assert '.not.' not in s and '%' not in s, s
        out, i = '', 0
        while i < len(s):
            m = re.match(r'[a-z_]\w*', s[i:])
            if not m or (i > 0 and (s[i - 1].isdigit() or s[i - 1] == '.')):
                out += s[i]
                i += 1
                continue
            name = m.group()
            i += len(name)
            while i < len(s) and s[i] == ' ' and s[i:].lstrip()[:1] == '(' and (name in arrays or name in self.env):
                i += 1
            if name in arrays and i < len(s) and s[i] == '(':
                end = closing(s, i)
                out += f'{name}[{self.expression(s[i + 1:end], arrays)}]'
                i = end + 1
            elif name in arrays and not re.match(r'\s*\[', s[i:]):
                out += f'{name}[...]'
            else:
                out += name
        return out.strip()

    def target(self, text, arrays):
        return self.expression(text, arrays)

    def body(self, lines, arrays, finish):
        """Translates statements, with indentation."""
        out, depth, cases = [], 0, 0
        loops = []

        def put(s):
            out.append('    ' * depth + s)

        for line in lines:
            low = re.sub(r'^\d+\s+(?=\w)', '', line.lower())
            plainline = re.sub(r'^\d+\s+(?=\w)', '', line)
            if re.match(r'^(use|implicit|save|public|private|format|log_scope\w*|write|print|open|close|rewind|external|intent)\b', low) or low == 'contains':
                continue
            if re.match(r'^call (screenmessage|allmessage|logmessage|openfileforread)\b', low):
                continue
            if re.match(r'^(call terminate|stop)\b', low):
                put("raise RuntimeError('ADCIRC would stop here')")
                continue
            if re.match(r'^end ?(if|do|select)\b', low):
                if re.match(r'^end ?do', low):
                    put('pass')
                    depth -= 1
                    after = loops.pop()
                    if after:
                        put('else: ' + after)
                else:
                    put('pass')
                    depth -= 1
                continue
            if (m := re.match(r'^select case\s*(\(.*\))$', low)):
                cases += 1
                put(f'case_{cases} = {self.expression(m.group(1), arrays)}')
                put('if False:')
                depth += 1
                continue
            if (m := re.match(r'^case\s*\((.*)\)$', low)):
                put('pass')
                depth -= 1
                put(f'elif case_{self._case_at(out, depth)} in ({m.group(1)},):')
                depth += 1
                continue
            if low == 'case default':
                put('pass')
                depth -= 1
                put('else:')
                depth += 1
                continue
            if (m := re.match(r'^else ?if\s*\(', low)):
                end = closing(plainline, m.end() - 1)
                put('pass')
                depth -= 1
                put(f'elif {self.expression(plainline[m.end():end], arrays)}:')
                depth += 1
                continue
            if low == 'else':
                put('pass')
                depth -= 1
                put('else:')
                depth += 1
                continue
            if (m := re.match(r'^if\s*\(', low)):
                end = closing(plainline, m.end() - 1)
                condition = self.expression(plainline[m.end():end], arrays)
                rest = plainline[end + 1:].strip()
                if rest.lower() == 'then':
                    put(f'if {condition}:')
                    depth += 1
                else:
                    inner = self.body([rest], arrays, finish)
                    if inner:
                        put(f'if {condition}:')
                        out.extend('    ' * (depth + 1) + x for x in inner)
                continue
            if low == 'do':
                put('while True:')
                depth += 1
                loops.append(None)
                continue
            if (m := re.match(r'^do\s+(\w+)\s*=\s*(.*)$', low)):
                first, last = (self.expression(x, arrays) for x in split(m.group(2)))
                put(f'for {m.group(1)} in range({first}, {last} + 1):')
                depth += 1
                loops.append(f'{m.group(1)} = max({first}, {last} + 1)')
                continue
            if low == 'exit':
                put('break')
                continue
            if low == 'cycle':
                put('continue')
                continue
            if low == 'return':
                put(finish)
                continue
            if (m := re.match(r'^where\s*\(', low)):
                end = closing(plainline, m.end() - 1)
                left, right = plainline[end + 1:].split('=', 1)
                place = re.match(r'^(\w+)\[(.*)\]$', self.target(left, arrays))
                key = 'np_s[' + place.group(2) + ']'
                put(f'where_({self.expression(plainline[m.end():end], arrays)}, {place.group(1)}, {key}, {self.expression(right, arrays)})')
                continue
            if (m := re.match(r'^allocate\s*\((.*)\)$', low)):
                for item in split(m.group(1)):
                    name, shape = re.match(r'^(\w+)\s*\((.*)\)$', item).groups()
                    put(f'{name} = Array(({self.expression(shape, arrays)},), {arrays[name]!r})')
                continue
            if (m := re.match(r'^read\s*\(22\s*,\s*(\d+)\)\s*(.*)$', low)):
                items = []
                for item in split(m.group(2)):
                    loop = re.match(r'^\((.*),\s*i\s*=\s*1\s*,\s*4\)$', item)
                    items += [re.sub(r'\bi\b', str(k), loop.group(1)) for k in (1, 2, 3, 4)] if loop else [item]
                put(', '.join(self.target(x, arrays) for x in items) + f' = read_({m.group(1)})')
                continue
            if (m := re.match(r'^call\s+(\w+)\s*(?:\((.*)\))?$', plainline, re.I)):
                name = m.group(1).lower()
                given = split(m.group(2) or '')
                results = [self.target(given[i], arrays) for i in self.outs[name]]
                sent = [self.expression(a, arrays) for a in given]
                sent = ['None' if i in self.outs[name] else a for i, a in enumerate(sent)]
                put((', '.join(results) + ', = ' if results else '') + f'{name}({", ".join(sent)})')
                continue
            if DECLARED.match(low):
                raise SyntaxError('late declaration: ' + line)
            depth_now, cut = 0, None
            for i, c in enumerate(plainline):
                depth_now += (c == '(') - (c == ')')
                if c == '=' and depth_now == 0:
                    cut = i
                    break
            if cut is None:
                raise SyntaxError('not understood: ' + line)
            left, right = plainline[:cut], plainline[cut + 1:]
            value = self.expression(right, arrays)
            call = re.match(r'^(\w+)\((.*)\)$', value)
            if call and self.outs.get(call.group(1)):
                given = split(call.group(2))
                places = self.outs[call.group(1)]
                sent = ['None' if i in places else a for i, a in enumerate(given)]
                put(f'{self.target(left, arrays)}, {", ".join(given[i] for i in places)} = {call.group(1)}({", ".join(sent)})')
                continue
            put(f'{self.target(left, arrays)} = {value}')
        return out

    @staticmethod
    def _case_at(out, depth):
        """Number of the select statement that is open at this depth."""
        for line in reversed(out):
            m = re.match(r'^( *)case_(\d+) = ', line)
            if m and len(m.group(1)) == 4 * depth:
                return m.group(2)
        raise SyntaxError('case without select')

    def module(self, text):
        """Declarations at the head of a module."""
        names = set()
        for line in statements(text):
            if DECLARED.match(line):
                for name, code in self.declare(line, self.kinds, names, False):
                    self.env[name] = eval(code, self.env)

    def routine(self, text, name, keep=()):
        """Adds one subroutine or function. Names in keep hold their value between calls."""
        name = name.lower()
        m = re.search(rf'^[^\n!]*\b(subroutine|function)\s+{name}\s*(\(|$)', text, re.I | re.M)
        end = re.search(rf'^\s*end\s*{m.group(1)}\b[^\n]*$', text[m.end():], re.I | re.M)
        lines = statements(text[m.start():m.end() + end.start()])
        head = re.search(r'\((.*)\)', re.sub(r'^.*?\b(?:subroutine|function)\b', '', lines[0], flags=re.I))
        arguments = [a.lower() for a in split(head.group(1))] if head else []
        own, names, arrays = {}, set(arguments), dict(self.kinds)
        before, rest, outs = [], [], []
        for line in lines[1:]:
            if not DECLARED.match(line):
                rest.append(line)
                continue
            declared = set()
            made = self.declare(line, own, declared, True)
            names |= declared
            if re.search(r'intent\s*\(\s*out\s*\)', line, re.I):
                outs += [n for n in declared if n not in own]
            before += [f'{n} = {code}' for n, code in made if n not in arguments]
        for n in names:
            arrays.pop(n, None)
        arrays.update(own)
        function = m.group(1).lower() == 'function'
        outs = sorted((arguments.index(n) for n in outs if n in arguments))
        self.outs[name] = outs
        results = ([name + '_'] if function else []) + [arguments[i] for i in outs]
        finish = 'return ' + (results[0] if len(results) == 1 and function else '(' + ''.join(r + ', ' for r in results) + ')')
        if function:
            rest = [re.sub(rf'^((?:if\s*\(.*\)\s*)?){name}(\s*(?:\([^)]*\))?\s*)=(?!=)', rf'\1{name}_\2=', l, flags=re.I) for l in rest]
            if name in arrays:
                arrays[name + '_'] = arrays.pop(name)
                before = [re.sub(rf'^{name} =', f'{name}_ =', b) for b in before]
            names = names - {name} | {name + '_'}
        before = [f'{n} = view_({n}, {own[n]!r})' for n in arguments if n in own] + before
        kept = {n.lower() for n in keep}
        code = self.body(rest, arrays, finish)
        used = {w for l in code for w in re.findall(r'[a-z_]\w*', l)}
        shared = sorted(((used - names) | (kept & names)) & ({w for l in code for w in self._assigned(l)}))
        if kept:
            for b in before:
                if b.split(' = ')[0] in kept:
                    exec(b, self.env)
            before = [b for b in before if b.split(' = ')[0] not in kept]
        source = [f'def {name}({", ".join(arguments)}):'] + ([f'    global {", ".join(shared)}'] if shared else [])
        source += ['    ' + l for l in before + code] + ['    ' + finish]
        self.env['np_s'] = np.s_
        exec('\n'.join(source), self.env)
        return '\n'.join(source)

    @staticmethod
    def _assigned(line):
        m = re.match(r'^\s*(?:for (\w+) in|([^=(]*[^=!<>(])=(?!=))', line)
        if line.strip().startswith('else: '):
            return [line.strip()[6:].split(' = ')[0]]
        if not m:
            return []
        if m.group(1):
            return [m.group(1)]
        return [x for x in re.findall(r'(?<![\w\[.])([a-z_]\w*)(?![\w\[(])', re.sub(r'\[.*?\]', '[]', m.group(2)))]


def descriptors(text):
    """Expands a format into single items, such as ('x',), ('i', 4, 2), ('f', 8, 4), ('a', 10) and ('s', 'AL,')."""
    items = []
    for part in split(text):
        pieces = re.findall(r'"[^"]*"|\d*x|\d*\(.*\)|\d*[iaf]\d+(?:\.\d+)?', part, re.I)
        assert ''.join(pieces) == part.replace(' ', '') or '"' in part, part
        for p in pieces:
            if p[0] == '"':
                items.append(('s', p[1:-1]))
            elif (m := re.match(r'^(\d*)x$', p, re.I)):
                items += [('x',)] * int(m.group(1) or 1)
            elif (m := re.match(r'^(\d*)\((.*)\)$', p)):
                items += descriptors(m.group(2)) * int(m.group(1) or 1)
            else:
                n, kind, width, digits = re.match(r'^(\d*)([iaf])(\d+)(?:\.(\d+))?$', p, re.I).groups()
                items += [(kind.lower(), int(width), int(digits or 0))] * int(n or 1)
    return items


def read_line(form, line):
    line, at, out = line.ljust(400), 0, []
    for d in form:
        width = 1 if d[0] == 'x' else d[1]
        cell = line[at:at + width]
        at += width
        if d[0] == 'i':
            out.append(int(cell.replace(' ', '') or 0))
        elif d[0] == 'f':
            assert '.' in cell or not cell.strip(), cell
            out.append(float(cell.strip() or 0))
        elif d[0] == 'a':
            out.append(cell)
    return out


def write_line(form, values):
    values, out = list(values), ''
    for d in form:
        if d[0] == 'x':
            out += ' '
        elif d[0] == 's':
            out += d[1]
        else:
            v = values.pop(0)
            cell = str(v) if d[0] == 'a' else f'{v:.{d[2]}f}' if d[0] == 'f' else f'{v:0{d[2] or 1}d}'
            out += cell.rjust(d[1]) if len(cell) <= d[1] else '*' * d[1]
    assert not values
    return out
