"""Check tracked files and historical Git blobs without printing matched values."""
import re
import subprocess
from pathlib import Path

patterns = {
    'Stellar seed': rb'(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])',
    'PEM private key': rb'-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----',
    'GitHub token': rb'(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{30,}',
    'Cloud key ID': rb'(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])',
    'credential URL': rb'https?://[^/\s:@]+:[^/\s@]+@',
}
rules = {label: re.compile(rule) for label, rule in patterns.items()}
# Historical blobs reviewed by hand, by exact object ID and rule. Each holds a
# placeholder, never a real secret. The tracked files no longer contain them.
reviewed = {
    # drill/watch.test.mjs: a Slack webhook URL with a placeholder user and
    # password, used to check that webhook URLs with credentials are refused.
    ('0f45a4a01299d6faae5885925d895db1c0cb6069', 'credential URL'),
    ('26602167bb37facaf7c16bded67650f9d816a28c', 'credential URL'),
    ('c94057a475f84ff5ed5561002fb74fa708cd4beb', 'credential URL'),
}
findings = set()


def git(*args):
    return subprocess.check_output(['git', *args])


def check(name, data):
    for rule, pattern in rules.items():
        if pattern.search(data) and (name, rule) not in reviewed:
            findings.add((name, rule))


files = git('ls-files', '-z').decode().split('\0')[:-1]
for path in files:
    if Path(path).is_file():
        check(path, Path(path).read_bytes())
objects = git('rev-list', '--objects', '--all').splitlines()
# Stream through one git process to avoid spawning a process per object.
proc = subprocess.Popen(['git', 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
count = 0
for line in objects:
    oid = line.split(b' ', 1)[0]
    proc.stdin.write(oid + b'\n')
    proc.stdin.flush()
    _, kind, size = proc.stdout.readline().split()
    data = proc.stdout.read(int(size))
    if proc.stdout.read(1) != b'\n':
        raise SystemExit('Truncated Git object')
    if kind in (b'blob', b'commit'):
        check(oid.decode(), data)
        count += 1
proc.stdin.close()
if proc.wait():
    raise SystemExit('Unable to scan history')
for name, rule in sorted(findings):
    print(name, rule)
print(f'Scanned {len(files)} tracked paths and {count} historical objects. Findings {len(findings)}')
raise SystemExit(bool(findings))
