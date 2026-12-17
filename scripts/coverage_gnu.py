"""Measure executable Rust source lines on Windows GNU using DWARF and GDB.

Run from the workspace root. Only debugs locally built test targets and the
CLI against the public evidence fixture. Counts a line once across binaries.
This is an independent fallback, not the LLVM source-region metric.
"""
from collections import defaultdict
from functools import cache
import json
from pathlib import Path
import re
import subprocess
import tempfile

def output(*args):
    return subprocess.check_output(args, encoding='utf-8', errors='replace')

@cache
def production_end(path):
    # Each inline test module in this workspace is the last item in its file.
    text = Path(path).read_text(encoding='utf8')
    before, marker, tests = text.partition('#[cfg(test)]\nmod tests {')
    if marker and (not tests.rstrip().endswith('}') or '\n}\n' in tests.rstrip()[:-1]):
        raise RuntimeError('Review non-final test module in ' + path)
    return len(before.splitlines())

def line_map(exe):
    headers = output('objdump', '-h', exe)
    text = int(re.search(r'\.text\s+\w+\s+(\w+)', headers)[1], 16)
    active = None
    mapping = defaultdict(list)
    tables = output('gdb','--batch','--nx','--quiet',exe,
                    '-ex','maintenance expand-symtabs lb-',
                    '-ex','maintenance info line-table lb-.*src')
    for row in tables.splitlines():
        if row.startswith('symtab:'):
            match = re.search(r'(crates/lb-[^/]+/src/[^ ]+\.rs) ',row.replace('\\','/'))
            active = match[1] if match else None
        elif active:
            m = re.match(r'\d+\s+([1-9]\d*)\s+(0x[0-9a-f]+)\s+0x[0-9a-f]+\s+Y',row)
            if m and int(m[1]) <= production_end(active):
                mapping[int(m[2],16)-text].append((active,int(m[1])))
    return mapping

# Resolve ASLR in the current process and stop once per statement address.
trace = r"""
import gdb, re, json
gdb.execute('set confirm off')
gdb.execute('set pagination off')
gdb.execute('set print thread-events off')
gdb.execute('set breakpoint always-inserted on')
gdb.execute('starti ' + args, to_string=True)
base = int(re.search(r'(0x[0-9a-f]+) - 0x[0-9a-f]+ is \.text',gdb.execute('info files',to_string=True))[1],16)
points = [gdb.Breakpoint('*'+hex(base+pc),temporary=True,internal=True) for pc in offsets]
hits = set()
def record(event):
    if isinstance(event,gdb.BreakpointEvent):
        hits.add(int(gdb.selected_frame().pc())-base)
gdb.events.stop.connect(record)
while gdb.selected_inferior().pid:
    gdb.execute('continue',to_string=True)
if int(gdb.parse_and_eval('$_exitcode')) != 0:
    raise RuntimeError('test failed under debugger')
with open(dest,'w') as f:
    json.dump(sorted(hits),f)
"""

lines, visited = set(), set()
def measure(exe,args,stdin=None):
    mapping = line_map(exe)
    lines.update(line for locations in mapping.values() for line in locations)
    offsets = [pc for pc,locations in mapping.items() if any(line not in visited for line in locations)]
    if not offsets:
        return
    with tempfile.TemporaryDirectory(dir='target') as tmp:
        here = Path(tmp)
        if stdin is not None:
            (here/'input.json').write_text(json.dumps(stdin))
            args += ' < ' + (here/'input.json').as_posix()
        dest = (here/'hits.json').as_posix()
        script = here/'trace.py'
        script.write_text(f'args={args!r}\ndest={dest!r}\noffsets={offsets!r}\n'+trace)
        result = subprocess.run(['gdb','--batch','--nx','--quiet',exe,'-x',script.as_posix()],
                                capture_output=True,text=True,timeout=180)
        if result.returncode or not Path(dest).exists():
            raise RuntimeError(result.stdout[-300:]+result.stderr[-500:])
        for pc in json.loads(Path(dest).read_text()):
            visited.update(mapping[pc])
        print(Path(exe).name, args.split()[0], len(visited),len(lines),flush=True)

def cargo(*args):
    for row in output('cargo',*args,'--locked','--offline','--message-format=json').splitlines():
        item=json.loads(row)
        if item.get('executable') and (args[0] != 'test' or item['profile']['test']):
            yield item['executable']

for exe in cargo('test','--workspace','--no-run'):
    measure(exe,'--test-threads=1')
cli = next(cargo('build','-p','lb-cli'))
data = json.loads(Path('out/example/report.json').read_text())
measure(cli,'replay')
measure(cli,'inspect',data['inspection'])
measure(cli,'recover',dict(data['claim'],holdings=data['after'][1]))
for file in sorted(set(f for f,_ in lines)):
    total = {n for f,n in lines if f==file}
    missing = {n for f,n in lines-visited if f==file}
    print(f'{file} {len(total)-len(missing)}/{len(total)} missing {sorted(missing)}')
expected = {p.as_posix() for p in Path('crates').glob('*/src/**/*.rs')}
if expected != {f for f,n in lines}:
    raise SystemExit('Missing or unexpected source files')
print(f'Workspace DWARF lines {len(visited)}/{len(lines)} = {100*len(visited)/len(lines):.2f}%')
raise SystemExit(len(visited) * 100 < 80 * len(lines))
