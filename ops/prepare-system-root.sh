#!/usr/bin/env bash
# Generated from ops/system_setup.py by scripts/build-system-installer.py.
# Prepare ONLY the new Escapade server. Never deploy/start the application.
# Review first; run as root after DNS A=147.45.165.151, no AAAA, TCP 80/443 open.
set +x
set -euo pipefail
umask 077
ulimit -c 0
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 ESCAPADE_SETUP_SCRIPT="${BASH_SOURCE[0]}" /usr/bin/python3 - "$@" <<'ESCAPADE_PYTHON'
"""Escapade system preparation only. No application download or deployment.

Root invocation is intentionally restricted to one server. The generated shell
installer embeds this module; tests use the same implementation with fake OS
commands and a temporary filesystem. APT/ACME external effects are not reversible:
installed packages, package indexes and CA registrations may remain after failure.
Managed configuration, credentials and service state are journalled and restored.
"""
import contextlib
import calendar
import fcntl
import getpass
import grp
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import selectors
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import termios
import time
import uuid
import warnings

IP = '147.45.165.151'
APP = '/opt/room-configurator'
BASE = '/etc/room-configurator'
STATE = '/var/lib/room-configurator-setup'
LOG = '/var/lib/room-configurator-logs'
APP_UNIT = 'room-configurator.service'
WEB_UNIT = 'room-configurator-nginx.service'
RENEW_UNIT = 'room-configurator-renew.service'
TIMER = 'room-configurator-renew.timer'
UNITS = (APP_UNIT, WEB_UNIT, RENEW_UNIT, TIMER)
GLOBAL_UNITS = ('nginx.service', 'certbot.timer')
UNIT_DIR = '/etc/systemd/system/'
SUDOERS = '/etc/sudoers.d/room-configurator'
POLICY = '/usr/sbin/policy-rc.d'
MANAGED = (BASE, SUDOERS, *(UNIT_DIR + u for u in UNITS))
AUX = (LOG, '/var/lib/room-configurator-acme', '/var/lib/room-configurator-http', '/run/room-configurator-nginx')
SNAPSHOTS = (*MANAGED, *AUX, POLICY, STATE + '/complete.json')
SCHEMA = 2
MODEL = 'gpt-image-2.5-sunburst'
MARK = '# room-configurator-managed-v2'
PUBLIC_STATUS = '/var/lib/escapade-setup-status.json'


class SetupError(Exception):
    pass


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sync_directory(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def domain_ok(value):
    return len(value) <= 253 and bool(re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', value))


def require_no_codex_sudo(result):
    """A successful LIST request is not proof that the inspected user has rules.

    sudo-rs 0.2.13 run_list() returns Ok(()) after printing an empty listing;
    classic sudo also reports successful display of such a listing. Accept ONLY
    an explicit whole-response denial for codex. Any grant, parse/auth failure,
    unexpected output or mixed diagnostics stays fail-closed.
    """
    out, err = result.stdout.strip(), result.stderr.strip()
    host = r'[A-Za-z0-9][A-Za-z0-9_.-]*'
    denials = (
        rf'User codex is not allowed to run sudo on {host}\.',
        rf'sudo: Sorry, user codex may not run sudo on {host}\.',
        rf'sudo: user codex is not allowed to run sudo on {host}\.',
        r'sudo: codex is not in the sudoers file\.',
    )
    # Never discard stderr: a denial combined with a parser/plugin/hostname
    # error cannot prove the policy was evaluated completely.
    response = out or err
    if result.returncode in (0, 1) and not (out and err) and any(re.fullmatch(pattern, response) for pattern in denials):
        return
    if re.search(rf'^User codex may run the following commands on {host}:\s*$', out, re.MULTILINE):
        raise SetupError('codex already has sudo rules; refuse to add permissions without administrator review')
    raise SetupError('Cannot safely determine codex sudo permissions; inspect sudoers/query diagnostics as root. No permissions were changed.')


SUDO_COMMANDS = (
    '/usr/bin/systemctl start room-configurator.service',
    '/usr/bin/systemctl stop room-configurator.service',
    '/usr/bin/systemctl restart room-configurator.service',
    '/usr/bin/systemctl is-active room-configurator.service',
    '/usr/bin/systemctl --no-pager --full status room-configurator.service',
    '/usr/bin/journalctl --no-pager --unit=room-configurator.service --lines=200 --output=short-iso',
)


def require_only_configurator_sudo(result):
    """During resume, accept exactly our six grants, never extra privileges."""
    if result.returncode or result.stderr.strip():
        raise SetupError('Cannot verify existing configurator-only sudo rules')
    match = re.fullmatch(r'User codex may run the following commands on [A-Za-z0-9_.-]+:\s*\n(.+)', result.stdout.strip(), re.DOTALL)
    if not match:
        raise SetupError('Unrecognised existing sudo listing; administrator review required')
    commands = []
    for entry in re.split(r'\n(?=\s*\()', match[1]):
        item = re.fullmatch(r'\s*\(root\)\s+(.+)', entry, re.DOTALL)
        if not item:
            raise SetupError('Existing sudo grants use an unexpected run-as identity')
        value = item[1].strip()
        while True:
            tag = re.match(r'^(?:NOPASSWD|NOSETENV):\s*', value)
            if not tag: break
            value = value[tag.end():]
        commands.extend(' '.join(c.split()) for c in value.split(','))
    if len(commands) != len(SUDO_COMMANDS) or set(commands) != set(SUDO_COMMANDS):
        raise SetupError('Additional or modified sudo permissions detected; no changes made')


class DNS:
    """Real A/AAAA DNS queries (not NSS/getent, which can hide AAAA records)."""
    def __init__(self, resolv='/etc/resolv.conf'):
        self.servers = [line.split()[1] for line in Path(resolv).read_text().splitlines()
                        if line.split()[:1] == ['nameserver']]

    @staticmethod
    def name(data, offset, seen=None):
        seen = set() if seen is None else seen
        if offset in seen or len(seen) > 64:
            raise SetupError('Invalid compressed DNS name')
        seen.add(offset)
        parts = []
        while True:
            if offset >= len(data):
                raise SetupError('Truncated DNS name')
            size = data[offset]
            if size & 0xc0 == 0xc0:
                if offset + 1 >= len(data):
                    raise SetupError('Truncated DNS pointer')
                tail, _ = DNS.name(data, ((size & 63) << 8) | data[offset + 1], seen)
                return '.'.join(parts + [tail]), offset + 2
            if size & 0xc0 or size > 63:
                raise SetupError('Invalid DNS label')
            offset += 1
            if not size:
                return '.'.join(parts), offset
            if offset + size > len(data):
                raise SetupError('Truncated DNS label')
            parts.append(data[offset:offset + size].decode('ascii').lower())
            offset += size

    @staticmethod
    def parse(data, ident, domain, kind):
        if len(data) < 12:
            raise SetupError('Truncated DNS reply')
        rid, flags, qn, an, _, _ = struct.unpack('!6H', data[:12])
        if rid != ident or not flags & 0x8000 or flags & 0x7800 or flags & 0x0200 or flags & 15 or qn != 1:
            raise SetupError('DNS error, truncated answer or NXDOMAIN')
        name, pos = DNS.name(data, 12)
        if name != domain or data[pos:pos + 4] != struct.pack('!HH', kind, 1):
            raise SetupError('DNS question mismatch')
        pos += 4
        records, aliases = {}, {}
        for _ in range(an):
            owner, pos = DNS.name(data, pos)
            if pos + 10 > len(data):
                raise SetupError('Truncated DNS record')
            typ, cls, _, size = struct.unpack('!HHIH', data[pos:pos + 10])
            pos += 10
            end = pos + size
            if end > len(data):
                raise SetupError('Truncated DNS data')
            if cls == 1 and typ == 5:
                alias, _ = DNS.name(data, pos)
                aliases[owner] = alias
            if cls == 1 and typ == kind and size != (4 if kind == 1 else 16):
                raise SetupError('Invalid DNS address length')
            if cls == 1 and typ == kind:
                records.setdefault(owner, set()).add(str(ipaddress.ip_address(data[pos:end])))
            pos = end
        owner, visited = domain, set()
        while owner in aliases:
            if owner in visited:
                raise SetupError('DNS CNAME loop')
            visited.add(owner)
            owner = aliases[owner]
        return records.get(owner, set())

    def query(self, server, domain, kind):
        ident = secrets.randbits(16)
        labels = b''.join(bytes([len(x)]) + x.encode('ascii') for x in domain.split('.')) + b'\0'
        packet = struct.pack('!6H', ident, 0x100, 1, 0, 0, 0) + labels + struct.pack('!HH', kind, 1)
        family = socket.AF_INET6 if ':' in server else socket.AF_INET
        with socket.socket(family, socket.SOCK_DGRAM) as sock:
            sock.settimeout(5)
            sock.connect((server, 53))
            sock.send(packet)
            data = sock.recv(65535)
        if len(data) >= 4 and struct.unpack('!H', data[2:4])[0] & 0x0200:
            with socket.socket(family, socket.SOCK_STREAM) as sock:
                sock.settimeout(5)
                sock.connect((server, 53))
                sock.sendall(struct.pack('!H', len(packet)) + packet)
                def exact(size):
                    result = b''
                    while len(result) < size:
                        chunk = sock.recv(size - len(result))
                        if not chunk:
                            raise SetupError('Truncated DNS TCP reply')
                        result += chunk
                    return result
                data = exact(struct.unpack('!H', exact(2))[0])
        return self.parse(data, ident, domain, kind)

    def check(self, domain):
        answers = []
        for server in self.servers:
            try:
                a = self.query(server, domain, 1)
                aaaa = self.query(server, domain, 28)
            except (OSError, SetupError, UnicodeError):
                continue
            # A successful but wrong response must not be hidden by another resolver.
            if a != {IP} or aaaa:
                raise SetupError('DNS requires exactly A=147.45.165.151 and NO AAAA (IPv4-only setup)')
            answers.append(server)
        if not answers:
            raise SetupError('A/AAAA DNS verification failed; no configuration or packages changed')


class System:
    def run(self, *args, check=True):
        lock_fd = getattr(self, 'lock_fd', None)
        if args[0] == 'apt-get' and lock_fd is not None:
            args = (args[0], '-o', f'APT::Keep-Fds::={lock_fd}', *args[1:])
        with subprocess.Popen(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              start_new_session=True,
                              pass_fds=(lock_fd,) if lock_fd is not None else (),
                              env={'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LANG': 'C.UTF-8',
                                   'DEBIAN_FRONTEND': 'noninteractive', 'NEEDRESTART_MODE': 'l'}) as child:
            try:
                if args[0] in ('apt-get', 'certbot'):
                    # Stream slow commands into the detached job's persistent
                    # log instead of hiding all output until completion.
                    limit = 3600 if args[0] == 'apt-get' else 1200
                    deadline = time.monotonic() + limit
                    captured = {child.stdout: [], child.stderr: []}
                    with selectors.DefaultSelector() as selector:
                        for stream in captured:
                            selector.register(stream, selectors.EVENT_READ)
                        while selector.get_map():
                            if time.monotonic() > deadline:
                                raise SetupError(f'Timeout while running {args[0]}; inspect persistent job log')
                            for event, _ in selector.select(timeout=1):
                                chunk = os.read(event.fileobj.fileno(), 8192)
                                if not chunk:
                                    selector.unregister(event.fileobj)
                                    continue
                                text = chunk.decode('utf-8', errors='replace')
                                captured[event.fileobj].append(text)
                                print(text, end='', flush=True)
                    child.wait(timeout=max(1, deadline-time.monotonic()))
                    out, err = ''.join(captured[child.stdout]), ''.join(captured[child.stderr])
                else:
                    out, err = child.communicate(timeout=120)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGTERM)
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait()
                raise
            result = subprocess.CompletedProcess(args, child.returncode, out, err)
        if check and result.returncode:
            # Commands never receive the API key as argument or environment.
            raise SetupError(f'Command failed ({result.returncode}): {args[0]} {args[1] if len(args)>1 else ""}\n{result.stderr[-1800:]}')
        return result

    def state(self, unit):
        result = self.run('systemctl', 'show', unit, '-p', 'LoadState', '-p', 'ActiveState', '-p', 'UnitFileState', '-p', 'FragmentPath', '-p', 'DropInPaths', '-p', 'User', '-p', 'Group', check=False)
        return dict(line.split('=', 1) for line in result.stdout.splitlines() if '=' in line)

    def server_identity(self, root):
        if os.geteuid() != 0 or root != Path('/'):
            raise SetupError('Run this installer as root on the designated server')
        interfaces = json.loads(self.run('ip', '-j', '-4', 'addr', 'show', 'scope', 'global').stdout)
        if IP not in {a['local'] for i in interfaces for a in i.get('addr_info', [])}:
            raise SetupError('Wrong server: expected 147.45.165.151')

    def identity(self, root):
        self.server_identity(root)
        user = pwd.getpwnam('codex')
        app = root / APP.lstrip('/')
        if user.pw_uid == 0 or grp.getgrgid(user.pw_gid).gr_name != 'codex' or app.is_symlink() or not app.is_dir() or app.stat().st_uid != user.pw_uid or app.stat().st_mode & 0o022:
            raise SetupError('Expected a real application directory owned by non-root codex')
        groups = set(self.run('id', '-nG', 'codex').stdout.split())
        if groups & {'root', 'sudo', 'wheel', 'docker', 'lxd', 'disk', 'shadow', 'adm', 'systemd-journal'}:
            raise SetupError('codex already belongs to a privileged group; administrator review required')
        self.run('runuser', '-u', 'codex', '--', 'test', '-w', APP)

    def ports(self):
        result = self.run('ss', '-H', '-lnt').stdout
        return {int(line.split()[3].rsplit(':', 1)[1]) for line in result.splitlines() if line.split()}

    def owns_web_ports(self):
        state = self.run('systemctl', 'show', WEB_UNIT, '-p', 'MainPID').stdout.strip()
        pid = state.removeprefix('MainPID=')
        if not pid.isdigit() or pid == '0': return False
        for line in self.run('ss', '-H', '-lntp').stdout.splitlines():
            if int(line.split()[3].rsplit(':',1)[1]) in (80,443) and f'pid={pid},' not in line:
                return False
        return True


class Installer:
    def __init__(self, domain, system=None, dns=None, root=Path('/'), prompt=None, progress=None):
        if not domain_ok(domain):
            raise SetupError('Invalid domain')
        self.domain, self.sys, self.root = domain, system or System(), Path(root)
        self.dns = dns
        self.prompt = prompt or self.ask
        self.state_dir = self.path(STATE)
        self.pending = self.state_dir / 'pending.json'
        self.preparing = self.state_dir / 'preparing.json'
        self.manifest = self.state_dir / 'complete.json'
        self.package_masks = self.state_dir / 'package-masks.json'
        self.tx = None
        self.resuming = False
        self.resume_model = None
        self.resume_key = None
        self.progress = progress or (lambda phase: print('STAGE: ' + phase, flush=True))

    def path(self, value):
        return self.root / value.lstrip('/')

    def safe_parents(self, path):
        path = Path(path)
        for parent in (path.parent, *path.parents):
            if parent == self.root.parent:
                break
            if parent.exists() and (parent.is_symlink() or parent.stat().st_uid != os.geteuid() or parent.stat().st_mode & 0o022):
                raise SetupError(f'Unsafe writable/non-root directory: {parent}')
            if parent == self.root:
                break

    def secure_dir(self, path):
        self.safe_parents(path / 'probe')
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
        if path.is_symlink() or path.stat().st_uid != os.geteuid() or path.stat().st_mode & 0o077:
            raise SetupError(f'Expected private root directory: {path}')

    def atomic(self, path, content, mode=0o600):
        self.safe_parents(path)
        if path.is_symlink():
            raise SetupError(f'Refusing symlink: {path}')
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, temp = tempfile.mkstemp(prefix='.room-configurator-', dir=path.parent)
        try:
            with os.fdopen(fd, 'wb') as stream:
                stream.write(content.encode() if isinstance(content, str) else content)
                stream.flush()
                os.fsync(stream.fileno())
                os.fchmod(stream.fileno(), mode)
            os.replace(temp, path)
            dfd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(dfd)
            finally:
                os.close(dfd)
        finally:
            if os.path.exists(temp):
                os.unlink(temp)

    @contextlib.contextmanager
    def locked(self, name='setup.lock'):
        if name not in ('setup.lock', 'launch.lock'):
            raise SetupError('Invalid lock name')
        directory = self.path('/run/room-configurator-setup')
        self.secure_dir(directory)
        path = directory / name
        self.safe_parents(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        previous_fd = getattr(self.sys,'lock_fd',None)
        fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            info = os.fstat(fd)
            if info.st_uid != os.geteuid() or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_mode & 0o077:
                raise SetupError('Unsafe setup lock')
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise SetupError('Another setup is running; no changes made') from None
            if name == 'setup.lock': self.sys.lock_fd = fd
            yield
        finally:
            if name == 'setup.lock': self.sys.lock_fd = locals().get('previous_fd')
            os.close(fd)

    def load(self, path):
        self.safe_parents(path)
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise SetupError(f'Unsafe setup state: {path}')
        return json.loads(path.read_text())

    def inspect(self):
        """Read-only, secret-free inventory; no nginx -t/log creation here."""
        packages = {}
        for name in ('nodejs','nginx','certbot','ca-certificates'):
            result = self.sys.run('dpkg-query','-W','-f=${Version} ${db:Status-Status}',name,check=False)
            packages[name] = result.stdout.strip() if result.returncode == 0 else 'not installed'
        audit = self.sys.run('dpkg','--audit',check=False)
        paths = {}
        for name in dict.fromkeys((*MANAGED,*AUX,*self.file_names(),POLICY,str(STATE)+'/pending.json',str(STATE)+'/complete.json',BASE+f'/acme/live/{self.domain}/fullchain.pem',BASE+f'/acme/live/{self.domain}/privkey.pem')):
            path = self.path(name)
            if not os.path.lexists(path):
                paths[name] = {'exists':False}
                continue
            info = path.lstat()
            paths[name] = {'exists':True,'mode':oct(stat.S_IMODE(info.st_mode)),'uid':info.st_uid,'gid':info.st_gid,'symlink':path.is_symlink()}
            if stat.S_ISREG(info.st_mode) and name not in (BASE+'/openai-key',BASE+f'/acme/live/{self.domain}/privkey.pem'):
                paths[name]['sha256']=digest(path)
        return {'domain':self.domain,'ip':IP,'packages':packages,'dpkg_audit':audit.stdout.strip(),
                'dpkg_audit_exit':audit.returncode,'services':{u:self.sys.state(u) for u in (*UNITS,*GLOBAL_UNITS)},
                'listening_ports':sorted(self.sys.ports()),'paths':paths,
                'pending':self.pending.exists(),'complete':self.manifest.exists()}

    def validate_partial(self, pending):
        if pending.get('schema') != SCHEMA or pending.get('domain') != self.domain or set(pending.get('paths',{})) != set(SNAPSHOTS) or set(pending.get('services',{})) != set((*UNITS,*GLOBAL_UNITS)):
            raise SetupError('Unrecognised partial installation journal; preserving all files for administrator review')
        if os.path.lexists(self.path(APP+'/current')) or self.sys.state(APP_UNIT).get('ActiveState') == 'active':
            raise SetupError('Application deployment exists; system setup will not alter it')
        if self.path(BASE).exists(): self.secure_dir(self.path(BASE))
        env = self.path(BASE+'/app.env')
        model = None
        if env.exists():
            match = re.fullmatch(re.escape(MARK)+r'\nNODE_ENV=production\nPORT=4173\nOPENAI_IMAGE_MODEL=([A-Za-z0-9._-]+)\n',env.read_text())
            if not match: raise SetupError('Partial app.env differs from the managed template')
            model = match[1]
        configs = self.configs(model or MODEL)
        for name in self.file_names():
            path = self.path(name)
            if not os.path.lexists(path): continue
            self.safe_parents(path)
            info = path.lstat()
            mode = configs[name][1] if name in configs else 0o600
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != mode:
                raise SetupError(f'Unsafe partial file: {name}')
            value = path.read_text()
            if name == BASE+'/openai-key':
                if not re.fullmatch(r'[A-Za-z0-9_-]+',value): raise SetupError('Invalid existing credential')
                self.resume_key = value
            elif name == BASE+'/nginx.conf':
                if value not in (self.nginx(False), self.nginx(True)): raise SetupError('Partial Nginx configuration was modified')
            elif value != configs[name][0]:
                raise SetupError(f'Partial configuration was modified: {name}')
        candidate = self.path(BASE+'/nginx.candidate.conf')
        if candidate.exists() and (candidate.is_symlink() or candidate.read_text()!=self.nginx(True)):
            raise SetupError('Unexpected Nginx candidate in partial installation')
        # Restore ONLY our temporary package-start policy, never delete live
        # HTTPS/configuration/certificates during adoption of a known partial run.
        record = pending['paths'][POLICY]
        if record.get('kind') not in ('absent','file','link'):
            raise SetupError('Invalid package-start policy backup metadata')
        policy = self.path(POLICY)
        if policy.exists() and not policy.is_symlink() and policy.read_text() == self.policy_text(record['kind']!='absent'):
            policy.unlink()
            if record['kind']=='file':
                saved=self.state_dir/'backup'/record['backup']
                self.atomic(policy,saved.read_bytes(),record['mode'])
                shutil.copystat(saved,policy); os.chown(policy,record['uid'],record['gid'])
            elif record['kind']=='link':
                policy.symlink_to(record['target']); os.chown(policy,record['uid'],record['gid'],follow_symlinks=False)
        elif record['kind']=='absent' and os.path.lexists(policy):
            raise SetupError('Unexpected package-start policy; preserving it unchanged')
        elif record['kind']=='file':
            saved=self.state_dir/'backup'/record['backup']
            if not policy.is_file() or policy.is_symlink() or policy.read_bytes()!=saved.read_bytes():
                raise SetupError('Package-start policy changed outside setup; administrator review required')
        elif record['kind']=='link' and (not policy.is_symlink() or os.readlink(policy)!=record['target']):
            raise SetupError('Package-start policy link changed outside setup')
        self.resuming, self.resume_model = True, model
        self.progress('validated_partial_installation')

    def preflight(self):
        self.sys.identity(self.root)
        for name in (BASE, STATE, SUDOERS, *(UNIT_DIR + u for u in UNITS)):
            self.safe_parents(self.path(name))
            if self.path(name).is_symlink():
                raise SetupError(f'Unexpected symlink: {name}')
        if self.pending.exists():
            if self.sys.state(APP_UNIT).get('ActiveState') == 'active':
                raise SetupError('Incomplete setup with active application: administrator recovery required')
            pending = self.load(self.pending)
            if pending.get('committed'):
                self.verify_complete(self.load(self.manifest))
                self.pending.unlink()
                shutil.rmtree(self.state_dir / 'backup')
            else:
                self.validate_partial(pending)
        elif self.preparing.exists():
            self.discard_unapplied_backup()
        if self.dns is None:
            self.dns = DNS(str(self.path('/etc/resolv.conf')))
        self.dns.check(self.domain)
        self.verify_package_masks()
        if self.manifest.exists():
            self.verify_complete(self.load(self.manifest))
            if self.resuming:
                completed=self.load(self.pending)
                completed['committed']=True
                self.atomic(self.pending,json.dumps(completed,sort_keys=True))
                self.pending.unlink()
                if self.state_dir.joinpath('backup').exists(): shutil.rmtree(self.state_dir/'backup')
                self.resuming=False
            return False
        self.sys.run('visudo', '-cf', '/etc/sudoers')
        has_own_rules = self.resuming and self.path(SUDOERS).exists()
        check_sudo = require_only_configurator_sudo if has_own_rules else require_no_codex_sudo
        check_sudo(self.sys.run('sudo', '-n', '-l', '-U', 'codex', check=False))
        # Cross-check as codex itself, without -U: sudo-rs may forbid -U even
        # for a user's own listing. List mode never executes an admin command.
        check_sudo(self.sys.run('runuser', '-u', 'codex', '--', 'sudo', '-n', '-l', check=False))
        if self.sys.state(APP_UNIT).get('ActiveState') == 'active' or os.path.lexists(self.path(APP + '/current')):
            raise SetupError('An unrecognised application deployment already exists')
        for name in (*MANAGED, *AUX):
            if os.path.lexists(self.path(name)) and not self.resuming:
                raise SetupError(f'Unmanaged configuration exists: {name}; will not overwrite')
        for unit in UNITS:
            current=self.sys.state(unit)
            if current.get('LoadState') not in ('not-found', None) and not (self.resuming and current.get('FragmentPath')==UNIT_DIR+unit and not current.get('DropInPaths')):
                raise SetupError(f'Conflicting service: {unit}')
        nginx = self.sys.state('nginx.service')
        if nginx.get('ActiveState') == 'active' or nginx.get('UnitFileState', '').startswith(('enabled', 'linked', 'alias')):
            raise SetupError('Existing global Nginx service is active/enabled; refusing to affect it')
        busy=self.sys.ports() & {80,443,4173}
        if busy and not (self.resuming and 4173 not in busy and self.sys.state(WEB_UNIT).get('ActiveState')=='active' and self.sys.owns_web_ports()):
            raise SetupError('Port 80, 443 or 4173 is in use by another service')
        audit=self.sys.run('dpkg','--audit',check=False)
        if audit.returncode or audit.stdout.strip():
            raise SetupError('dpkg reports unfinished package actions; administrator repair required before setup')
        node = self.sys.run('dpkg-query', '-W', '-f=${db:Status-Status}', 'nodejs', check=False)
        if node.returncode == 0 and node.stdout.strip() == 'installed':
            if int(self.sys.run('/usr/bin/node', '-p', 'process.versions.node.split(".")[0]').stdout.strip()) < 22:
                raise SetupError('Existing Node.js is older than 22; refusing automatic runtime upgrade')
        policy = self.path(POLICY)
        if os.path.lexists(policy):
            self.safe_parents(policy.resolve())
            info = policy.stat()
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o022 or not info.st_mode & 0o111:
                raise SetupError('Existing policy-rc.d is not a safe root-owned file')
        if any(os.path.lexists(self.path(p)) for p in (f'/etc/letsencrypt/live/{self.domain}', f'/etc/letsencrypt/renewal/{self.domain}.conf', '/etc/room-configurator.env')):
            raise SetupError('Conflicting certificate or legacy secret file; manual review required')
        nginx_dir = self.path('/etc/nginx')
        if nginx_dir.exists():
            if nginx_dir.is_symlink():
                raise SetupError('Unexpected Nginx directory symlink')
            for path in nginx_dir.rglob('*'):
                if path.is_file() and self.domain in path.read_text(errors='replace'):
                    raise SetupError(f'Domain is already mentioned in existing Nginx configuration: {path}')
        return True

    def check_units(self):
        for unit in UNITS:
            state = self.sys.state(unit)
            if state.get('DropInPaths'):
                raise SetupError(f'Unexpected systemd overrides for {unit}')
            if state.get('FragmentPath') != UNIT_DIR + unit:
                raise SetupError(f'Unexpected unit source for {unit}')
        state = self.sys.state(APP_UNIT)
        if state.get('User') != 'codex' or state.get('Group') != 'codex':
            raise SetupError('Effective application identity is not codex:codex')

    def verify_package_masks(self):
        if not self.package_masks.exists():
            return
        masks = self.load(self.package_masks)
        if not isinstance(masks, list) or len(masks) != len(set(masks)) or not set(masks) <= set(GLOBAL_UNITS):
            raise SetupError('Invalid package mask record')
        for unit in masks:
            path = self.path(UNIT_DIR + unit)
            self.safe_parents(path)
            if not path.is_symlink() or os.readlink(path) != '/dev/null' or path.lstat().st_uid != os.geteuid():
                raise SetupError('Package startup mask was changed; administrator review required')

    def mask_new_package_services(self, missing):
        masks = self.load(self.package_masks) if self.package_masks.exists() else []
        for unit, package in (('nginx.service', 'nginx'), ('certbot.timer', 'certbot')):
            if package not in missing or self.tx['services'][unit].get('LoadState') != 'not-found':
                continue
            path = self.path(UNIT_DIR + unit)
            self.safe_parents(path)
            if os.path.lexists(path):
                raise SetupError('Unexpected package service path; refusing to mask an existing unit')
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
            path.symlink_to('/dev/null')
            sync_directory(path.parent)
            masks.append(unit)
            self.atomic(self.package_masks, json.dumps(masks))
        # New, unused package services stay masked, including across power loss.
        # This is a retained package-install side effect, not an old service change.
        self.sys.run('systemctl', 'daemon-reload')

    def verify_complete(self, state):
        if state.get('schema') != SCHEMA or state.get('domain') != self.domain or state.get('ip') != IP:
            raise SetupError('Different setup version/domain: refuse automatic reconfiguration')
        self.secure_dir(self.path(BASE))
        for name, expected in state['files'].items():
            if name not in self.file_names():
                raise SetupError('Unexpected managed file in manifest')
            path = self.path(name)
            self.safe_parents(path)
            if path.is_symlink() or not path.is_file() or digest(path) != expected['sha256'] or stat.S_IMODE(path.stat().st_mode) != expected['mode'] or path.stat().st_uid != os.geteuid():
                raise SetupError(f'Managed configuration was changed: {name}; preserving it unchanged')
        if set(state['files']) != set(self.file_names()):
            raise SetupError('Incomplete manifest')
        self.check_cert()
        self.verify_package_masks()
        self.check_units()
        if int(self.sys.run('/usr/bin/node', '-p', 'process.versions.node.split(".")[0]').stdout.strip()) < 22:
            raise SetupError('Node.js 22+ required')
        self.sys.run('nginx', '-t', '-c', BASE + '/nginx.conf')
        self.sys.run('visudo', '-cf', '/etc/sudoers')
        for unit in (APP_UNIT, WEB_UNIT, TIMER):
            if not self.sys.state(unit).get('UnitFileState', '').startswith('enabled'):
                raise SetupError(f'Autostart state changed: {unit}; preserving current state')
        if self.sys.state(WEB_UNIT).get('ActiveState') != 'active' or self.sys.state(TIMER).get('ActiveState') != 'active':
            raise SetupError('Web/renewal service state changed; no automatic restart during repeat setup')
        print('Already configured and verified: NO-OP. No packages, files, credentials or services changed.')

    def begin(self):
        self.secure_dir(self.state_dir)
        backup = self.state_dir / 'backup'
        if backup.exists():
            raise SetupError('Unrecognised backup directory; preserve it for administrator review')
        self.atomic(self.preparing, json.dumps({'schema': SCHEMA, 'domain': self.domain, 'phase': 'snapshots-only'}))
        backup.mkdir(mode=0o700)
        records = {}
        for index, name in enumerate(SNAPSHOTS):
            path = self.path(name)
            saved = backup / str(index)
            if path.is_symlink():
                if name != POLICY:
                    raise SetupError('Unexpected managed symlink')
                records[name] = {'kind': 'link', 'target': os.readlink(path), 'uid': path.lstat().st_uid, 'gid': path.lstat().st_gid}
            elif path.is_dir():
                shutil.copytree(path, saved, symlinks=True)
                records[name] = {'kind': 'dir', 'backup': str(index)}
            elif path.exists():
                shutil.copy2(path, saved)
                records[name] = {'kind': 'file', 'backup': str(index), 'mode': stat.S_IMODE(path.stat().st_mode), 'uid': path.stat().st_uid, 'gid': path.stat().st_gid}
            else:
                records[name] = {'kind': 'absent'}
        self.tx = {'schema': SCHEMA, 'domain': self.domain, 'paths': records,
                   'services': {u: self.sys.state(u) for u in (*UNITS, *GLOBAL_UNITS)}}
        # The recovery journal must never become durable before its backups.
        for path in backup.rglob('*'):
            if path.is_file() and not path.is_symlink():
                with path.open('rb') as saved:
                    os.fsync(saved.fileno())
        for path in reversed([backup, *(p for p in backup.rglob('*') if p.is_dir() and not p.is_symlink())]):
            sync_directory(path)
        sync_directory(self.state_dir)
        self.atomic(self.pending, json.dumps(self.tx, sort_keys=True))
        self.preparing.unlink()

    def discard_unapplied_backup(self):
        state = self.load(self.preparing)
        if state.get('schema') != SCHEMA or state.get('phase') != 'snapshots-only':
            raise SetupError('Unknown incomplete snapshot state; manual review required')
        backup = self.state_dir / 'backup'
        if backup.exists():
            if backup.is_symlink():
                raise SetupError('Unexpected backup symlink')
            shutil.rmtree(backup)
        self.preparing.unlink()

    def restore(self, state):
        if state.get('schema') != SCHEMA or set(state.get('paths', {})) != set(SNAPSHOTS) or set(state.get('services', {})) != set((*UNITS, *GLOBAL_UNITS)):
            raise SetupError('Invalid recovery journal; manual recovery required')
        errors = []
        for unit in (TIMER, WEB_UNIT):
            if state['services'][unit].get('ActiveState') != 'active':
                self.sys.run('systemctl', 'stop', unit, check=False)
                if self.sys.state(unit).get('ActiveState') == 'active':
                    raise SetupError(f'Cannot stop {unit} for recovery; journal retained')
        for name, record in state['paths'].items():
            try:
                path = self.path(name)
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path)
                elif os.path.lexists(path):
                    path.unlink()
                if record['kind'] == 'file':
                    self.atomic(path, (self.state_dir / 'backup' / record['backup']).read_bytes(), record['mode'])
                    shutil.copystat(self.state_dir / 'backup' / record['backup'], path)
                    os.chown(path, record['uid'], record['gid'])
                elif record['kind'] == 'link':
                    path.symlink_to(record['target'])
                    os.chown(path, record['uid'], record['gid'], follow_symlinks=False)
                elif record['kind'] == 'dir':
                    shutil.copytree(self.state_dir / 'backup' / record['backup'], path, symlinks=True)
            except Exception as exc:
                errors.append(f'{name}: {exc}')
        result = self.sys.run('systemctl', 'daemon-reload', check=False)
        if result.returncode:
            errors.append('Cannot reload restored systemd definitions')
        for unit, previous in state['services'].items():
            # Never start/stop the app: setup does not run it, even during rollback.
            enabled = previous.get('UnitFileState', '').startswith('enabled')
            current = self.sys.state(unit)
            if current.get('UnitFileState', '').startswith('enabled') != enabled:
                action = 'enable' if enabled else 'disable'
                args = ('--runtime',) if previous.get('UnitFileState') == 'enabled-runtime' else ()
                self.sys.run('systemctl', action, *args, unit, check=False)
            if unit != APP_UNIT and (current.get('ActiveState') == 'active') != (previous.get('ActiveState') == 'active'):
                action = 'start' if previous.get('ActiveState') == 'active' else 'stop'
                self.sys.run('systemctl', action, unit, check=False)
            current = self.sys.state(unit)
            if current.get('UnitFileState', '').startswith('enabled') != enabled or (current.get('ActiveState') == 'active') != (previous.get('ActiveState') == 'active'):
                errors.append(f'Cannot restore service state: {unit}')
        if errors:
            raise SetupError('Recovery incomplete; journal and private backups retained: ' + '; '.join(errors))
        self.pending.unlink(missing_ok=True)
        self.preparing.unlink(missing_ok=True)
        shutil.rmtree(self.state_dir / 'backup')
        for name in ('policy.original', 'sudoers.candidate'):
            self.state_dir.joinpath(name).unlink(missing_ok=True)
        self.tx = None
        print('Previous managed configuration and service states restored. Installed packages/ACME account may remain.')

    @staticmethod
    def ask(existing=False):
        # stdin contains the embedded Python program, not user responses. Open
        # the controlling terminal independently for reading and writing. r+
        # creates BufferedRandom, which rejects a non-seekable tty on Python.
        try:
            with open('/dev/tty', 'r', encoding='utf-8') as reader, open('/dev/tty', 'w', encoding='utf-8', buffering=1) as writer:
                if not reader.isatty() or not writer.isatty():
                    raise SetupError('A controlling SSH terminal is required; reconnect using ssh -t or the Timeweb console.')
                os.set_inheritable(reader.fileno(), False)
                os.set_inheritable(writer.fileno(), False)
                original = termios.tcgetattr(reader.fileno())
                def line(prompt):
                    writer.write(prompt)
                    writer.flush()
                    value = reader.readline()
                    if not value:
                        raise EOFError('Terminal input ended')
                    return value.strip()
                try:
                    email = line("Email for Let's Encrypt (execution accepts its subscriber agreement): ")
                    reuse = existing if isinstance(existing,dict) else {}
                    if reuse.get('key'):
                        key=reuse['key']
                        writer.write('Existing protected API credential will be reused.\n')
                    else:
                        with warnings.catch_warnings():
                            # Never fall back to echoing the key or consuming stdin.
                            warnings.simplefilter('error', getpass.GetPassWarning)
                            key = getpass.getpass('API key (hidden, not exported): ', stream=writer)
                    default_model=reuse.get('model') or MODEL
                    model = line(f'Image model [{default_model}]: ') or default_model
                    return email, key, model
                finally:
                    # Restore the caller's tty on success, EOF, Ctrl-C and errors.
                    already_failing = sys.exc_info()[0] is not None
                    try:
                        termios.tcsetattr(reader.fileno(), termios.TCSADRAIN, original)
                    except (OSError, termios.error):
                        if not already_failing:
                            raise SetupError('The SSH terminal was lost; no system setup was started.') from None
        except (OSError, EOFError, termios.error, getpass.GetPassWarning) as error:
            raise SetupError('Interactive terminal input is unavailable or ended. Use an SSH terminal (ssh -t) or the Timeweb console; no installation was started.') from error

    @staticmethod
    def policy_text(had_policy):
        delegate = f'exec {STATE}/policy.original "$@"' if had_policy else 'exit 0'
        return '#!/bin/sh\nfor arg do\ncase "$arg" in nginx|nginx.service|certbot|certbot.service|certbot.timer) exit 101;; esac\ndone\n' + delegate + '\n'

    def install_packages(self):
        missing = []
        for package in ('nodejs', 'nginx', 'certbot', 'ca-certificates'):
            result = self.sys.run('dpkg-query', '-W', '-f=${db:Status-Status}', package, check=False)
            if result.returncode or result.stdout.strip() != 'installed':
                missing.append(package)
        if not missing:
            return
        # During package installation deny only nginx/certbot startup. Delegate all
        # other actions to the original root policy; always restore it afterwards.
        saved = self.state_dir / 'policy.original'
        policy = self.path(POLICY)
        had_policy = os.path.lexists(policy)
        if had_policy:
            shutil.copy2(policy, saved, follow_symlinks=True)
            with saved.open('rb') as stream:
                os.fsync(stream.fileno())
            sync_directory(saved.parent)
        policy_text = self.policy_text(had_policy)
        if policy.is_symlink():
            policy.unlink()
        self.atomic(policy, policy_text, 0o755)
        try:
            self.sys.run('apt-get', 'update')
            flags = ('--no-upgrade', '--no-remove', '--no-install-recommends')
            plan = self.sys.run('apt-get', '--simulate', 'install', *flags, *missing).stdout
            if re.search(r'^(?:Remv|Purg)\s|^Inst\s+\S+\s+\[', plan, re.MULTILINE):
                raise SetupError('Package plan upgrades/removes existing software; administrator review required')
            self.mask_new_package_services(missing)
            self.sys.run('apt-get', 'install', '-y', *flags, *missing)
        finally:
            original = self.tx['paths'][POLICY]
            if policy.exists():
                policy.unlink()
            if original['kind'] == 'link':
                policy.symlink_to(original['target'])
                os.chown(policy, original['uid'], original['gid'], follow_symlinks=False)
            elif original['kind'] == 'file':
                self.atomic(policy, (self.state_dir / 'backup' / original['backup']).read_bytes(), original['mode'])
                shutil.copystat(self.state_dir / 'backup' / original['backup'], policy)
                os.chown(policy, original['uid'], original['gid'])
            if saved.exists():
                saved.unlink()
            # Persistent masks protect only newly introduced, unused package units.
            # Never disable, stop or reconfigure a pre-existing shared service.

    @staticmethod
    def file_names():
        return (BASE + '/app.env', BASE + '/openai-key', BASE + '/nginx.conf', BASE + '/renew-hook', BASE + '/certbot.ini',
                SUDOERS, *(UNIT_DIR + u for u in UNITS))

    def configs(self, model):
        app = f'''{MARK}
[Unit]
Description=Escapade furniture configurator
Wants=network-online.target
After=network-online.target
ConditionPathExists={APP}/current/server.mjs
StartLimitIntervalSec=60
StartLimitBurst=5
[Service]
Type=exec
User=codex
Group=codex
WorkingDirectory={APP}/current
EnvironmentFile={BASE}/app.env
UnsetEnvironment=OPENAI_API_KEY ROOM_DESIGN_ENV_FILE NODE_OPTIONS NODE_PATH
LoadCredential=openai-key:{BASE}/openai-key
ExecStart=/usr/bin/node {APP}/current/server.mjs
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
UMask=0077
LimitCORE=0
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
CapabilityBoundingSet=
AmbientCapabilities=
StandardOutput=journal
StandardError=journal
SyslogIdentifier=room-configurator
[Install]
WantedBy=multi-user.target
'''
        web = f'''{MARK}
[Unit]
Description=Dedicated Escapade HTTPS proxy
After=network-online.target
Wants=network-online.target
[Service]
Type=exec
RuntimeDirectory=room-configurator-nginx
RuntimeDirectoryMode=0755
ExecStartPre=/usr/sbin/nginx -t -q -c {BASE}/nginx.conf
ExecStart=/usr/sbin/nginx -c {BASE}/nginx.conf -g "daemon off;"
ExecReload=/usr/sbin/nginx -t -q -c {BASE}/nginx.conf
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
RestartSec=5
PrivateTmp=true
ProtectHome=true
[Install]
WantedBy=multi-user.target
'''
        flags = f'--config {BASE}/certbot.ini --config-dir {BASE}/acme --work-dir /var/lib/room-configurator-acme --logs-dir {LOG}/acme --no-directory-hooks'
        renew = f'''{MARK}
[Unit]
Description=Renew only the Escapade certificate
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
UMask=0077
ExecStart=/usr/bin/certbot renew {flags} --cert-name {self.domain} --quiet --deploy-hook {BASE}/renew-hook
'''
        timer = f'''{MARK}
[Unit]
Description=Renew Escapade HTTPS automatically
[Timer]
OnCalendar=*-*-* 02,14:00:00
RandomizedDelaySec=3600
Persistent=true
Unit={RENEW_UNIT}
[Install]
WantedBy=timers.target
'''
        policy = f'''{MARK}
Cmnd_Alias ROOM_CONFIGURATOR_CONTROL = /usr/bin/systemctl start room-configurator.service, \\
    /usr/bin/systemctl stop room-configurator.service, \\
    /usr/bin/systemctl restart room-configurator.service, \\
    /usr/bin/systemctl is-active room-configurator.service, \\
    /usr/bin/systemctl --no-pager --full status room-configurator.service, \\
    /usr/bin/journalctl --no-pager --unit=room-configurator.service --lines=200 --output=short-iso
codex ALL=(root) NOPASSWD: NOSETENV: ROOM_CONFIGURATOR_CONTROL
'''
        hook = f'''#!/bin/sh
{MARK}
set -eu
if [ "${{RENEWED_LINEAGE:-}}" = '{BASE}/acme/live/{self.domain}' ]; then
    /usr/sbin/nginx -t -q -c {BASE}/nginx.conf
    /usr/bin/systemctl reload {WEB_UNIT}
fi
'''
        return {UNIT_DIR + APP_UNIT: (app, 0o644), UNIT_DIR + WEB_UNIT: (web, 0o644),
                UNIT_DIR + RENEW_UNIT: (renew, 0o644), UNIT_DIR + TIMER: (timer, 0o644),
                SUDOERS: (policy, 0o440), BASE + '/renew-hook': (hook, 0o700),
                BASE + '/certbot.ini': (MARK + '\n', 0o600),
                BASE + '/app.env': (f'{MARK}\nNODE_ENV=production\nPORT=4173\nOPENAI_IMAGE_MODEL={model}\n', 0o600)}

    def nginx(self, tls=False):
        d = self.domain
        action = f'return 308 https://{d}$request_uri;' if tls else 'return 503 "Configurator not deployed.\\n";'
        http = f'''server {{
    listen 80 default_server;
    server_name {d};
    if ($host != {d}) {{ return 444; }}
    location ^~ /.well-known/acme-challenge/ {{
        root /var/lib/room-configurator-http;
        default_type text/plain;
        try_files $uri =404;
    }}
    location / {{ {action} }}
}}
'''
        https = f'''server {{
    listen 443 ssl;
    server_name {d};
    if ($host != {d}) {{ return 444; }}
    ssl_certificate {BASE}/acme/live/{d}/fullchain.pem;
    ssl_certificate_key {BASE}/acme/live/{d}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    location ~ /\\. {{ deny all; }}
    location / {{
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 900s;
        proxy_send_timeout 900s;
        proxy_intercept_errors off;
        error_page 502 504 =503 @not_deployed;
    }}
    location @not_deployed {{ default_type text/plain; return 503 "Configurator not running.\\n"; }}
}}
''' if tls else ''
        return f'''{MARK}
user www-data;
worker_processes auto;
pid /run/room-configurator-nginx/nginx.pid;
error_log {LOG}/nginx-error.log;
events {{ worker_connections 1024; }}
http {{
    default_type application/octet-stream;
    access_log {LOG}/nginx-access.log;
    server_tokens off;
    client_max_body_size 50m;
    client_body_temp_path /var/lib/room-configurator-http/body;
{http}{https}}}
'''

    def check_cert(self):
        base = self.path(BASE + f'/acme/live/{self.domain}')
        archive = self.path(BASE + '/acme').resolve()
        for name in ('fullchain.pem', 'privkey.pem'):
            target = (base / name).resolve(strict=True)
            if not target.is_relative_to(archive) or target.stat().st_uid != os.geteuid():
                raise SetupError('Certificate points outside private managed ACME store')
            if name == 'privkey.pem' and target.stat().st_mode & 0o077:
                raise SetupError('Unsafe certificate private-key permissions')
        self.sys.run('openssl', 'x509', '-noout', '-checkend', '86400', '-in', BASE + f'/acme/live/{self.domain}/fullchain.pem')

    def prepare(self):
        self.sys.identity(self.root)
        with self.locked():
            self.progress('inventory_and_preflight')
            if not self.preflight():
                return
            email, key, model = self.prompt()
            if self.resuming:
                key=self.resume_key or key
                model=self.resume_model or model
            if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or email.startswith('-'):
                raise SetupError('Invalid certificate email')
            if not re.fullmatch(r'[A-Za-z0-9_-]+', key) or not re.fullmatch(r'[A-Za-z0-9._-]+', model):
                raise SetupError('Invalid API key/model; no packages changed')
            try:
                if self.resuming:
                    self.tx=self.load(self.pending)
                else:
                    self.begin()
                self.progress('packages')
                self.install_packages()
                version = self.sys.run('/usr/bin/node', '-p', 'process.versions.node.split(".")[0]').stdout.strip()
                if int(version) < 22:
                    raise SetupError('Node.js 22+ required; no automatic upgrade of an existing runtime')
                self.secure_dir(self.path(BASE))
                for name in (LOG, '/var/lib/room-configurator-acme'):
                    self.secure_dir(self.path(name))
                # ACME HTTP files are public tokens, never API/certificate secrets.
                http_dir = self.path('/var/lib/room-configurator-http')
                self.safe_parents(http_dir)
                http_dir.mkdir(mode=0o755, exist_ok=True)
                os.chmod(http_dir, 0o755)
                runtime = self.path('/run/room-configurator-nginx')
                self.safe_parents(runtime)
                runtime.mkdir(mode=0o755, exist_ok=True)
                def put(name, content, mode=0o600):
                    path=self.path(name)
                    if self.resuming and path.exists():
                        if path.is_symlink() or path.read_text()!=content or stat.S_IMODE(path.stat().st_mode)!=mode:
                            raise SetupError(f'Refusing to overwrite changed partial file: {name}')
                        return
                    self.atomic(path,content,mode)
                self.progress('managed_configuration')
                put(BASE + '/openai-key', key, 0o600)
                del key
                configs = self.configs(model)
                for name, (content, mode) in configs.items():
                    if name == SUDOERS:
                        staged = self.state_dir / 'sudoers.candidate'
                        self.atomic(staged, content, mode)
                        self.sys.run('visudo', '-cf', str(staged))
                        continue
                    put(name, content, mode)
                self.sys.run('visudo', '-cf', '/etc/sudoers')
                self.sys.run('systemd-analyze', 'verify', *(UNIT_DIR + u for u in UNITS))
                # Reuse verified TLS/certificates from a known partial attempt.
                # Never downgrade a functioning TLS config to HTTP on retry.
                nginx_path=self.path(BASE+'/nginx.conf')
                if not nginx_path.exists(): put(BASE+'/nginx.conf',self.nginx(False))
                self.sys.run('nginx', '-t', '-c', BASE + '/nginx.conf')
                self.sys.run('systemctl', 'daemon-reload')
                self.check_units()
                if self.sys.state(WEB_UNIT).get('ActiveState')!='active':
                    self.sys.run('systemctl', 'start', WEB_UNIT)
                self.progress('certificate')
                cert=self.path(BASE+f'/acme/live/{self.domain}/fullchain.pem')
                if not cert.exists():
                    self.sys.run('certbot', 'certonly', '--config', BASE + '/certbot.ini', '--config-dir', BASE + '/acme', '--work-dir', '/var/lib/room-configurator-acme',
                             '--logs-dir', LOG + '/acme', '--no-directory-hooks', '--non-interactive',
                             '--agree-tos', '--email', email, '--webroot', '-w', '/var/lib/room-configurator-http',
                             '--cert-name', self.domain, '-d', self.domain)
                self.check_cert()
                # Write candidate, test BEFORE swapping the actual config.
                if nginx_path.read_text()!=self.nginx(True):
                    candidate = self.path(BASE + '/nginx.candidate.conf')
                    self.atomic(candidate, self.nginx(True))
                    self.sys.run('nginx', '-t', '-c', BASE + '/nginx.candidate.conf')
                    os.replace(candidate,nginx_path)
                    self.sys.run('systemctl', 'reload', WEB_UNIT)
                self.progress('certificate_renewal_dry_run')
                self.sys.run('certbot', 'renew', '--config', BASE + '/certbot.ini', '--config-dir', BASE + '/acme', '--work-dir', '/var/lib/room-configurator-acme',
                             '--logs-dir', LOG + '/acme', '--no-directory-hooks', '--cert-name', self.domain, '--dry-run')
                for unit in (APP_UNIT, WEB_UNIT, TIMER):
                    if not self.sys.state(unit).get('UnitFileState','').startswith('enabled'):
                        self.sys.run('systemctl', 'enable', unit)
                if self.sys.state(TIMER).get('ActiveState')!='active':
                    self.sys.run('systemctl', 'start', TIMER)
                self.progress('https_and_management_checks')
                # The 503 maintenance response is expected; TLS/connect errors fail.
                probe = self.sys.run('curl', '--silent', '--show-error', '--max-time', '15', '--resolve', f'{self.domain}:443:{IP}',
                                     '--output', '/dev/null', '--write-out', '%{http_code}', f'https://{self.domain}/')
                if probe.stdout.strip() != '503':
                    raise SetupError('Expected HTTPS maintenance response 503 before deployment')
                # Grant management rights only after effective User=codex and
                # all service/configuration checks have succeeded.
                put(SUDOERS, configs[SUDOERS][0], configs[SUDOERS][1])
                self.sys.run('visudo', '-cf', '/etc/sudoers')
                state = {'schema': SCHEMA, 'domain': self.domain, 'ip': IP, 'files': {name: {'sha256': digest(self.path(name)), 'mode': stat.S_IMODE(self.path(name).stat().st_mode)} for name in self.file_names()}}
                self.atomic(self.manifest, json.dumps(state, sort_keys=True))
                self.tx['committed'] = True
                self.atomic(self.pending, json.dumps(self.tx, sort_keys=True))
                self.tx = None
                self.pending.unlink()
                if self.state_dir.joinpath('backup').exists(): shutil.rmtree(self.state_dir / 'backup')
                self.state_dir.joinpath('sudoers.candidate').unlink(missing_ok=True)
                self.resuming=False
                self.progress('complete')
                print('System prepared. Application NOT downloaded, deployed or started. Own HTTPS returns 503 until approved deployment.')
            except BaseException:
                if self.resuming:
                    # The pre-existing partial installation is NOT a blank
                    # machine. Keep validated working TLS and journal intact.
                    self.progress('partial_state_retained_for_retry')
                    self.tx=None
                elif self.tx:
                    self.progress('rollback')
                    self.restore(self.tx)
                elif self.preparing.exists():
                    self.discard_unapplied_backup()
                raise


def utc_now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())


class SetupJobs:
    """Root-only durable jobs, submitted to PID 1, never tied to an SSH PTY."""
    FINAL = {'succeeded','failed','interrupted','not_started'}

    def __init__(self, domain='escapade.norrmobler.com', system=None, root=Path('/'), dns=None, prompt=None, source=None):
        self.inst=Installer(domain,system=system,root=root,dns=dns)
        self.sys,self.domain=self.inst.sys,domain
        self.directory=self.inst.path(STATE+'/jobs')
        self.public=self.inst.path(PUBLIC_STATUS)
        self.prompt=prompt or Installer.ask
        self.source=source

    def job(self, ident):
        if not re.fullmatch(r'[0-9a-f]{32}',ident): raise SetupError('Invalid setup job id')
        return self.directory/ident

    def record(self, ident, state=None, phase=None, **extra):
        path=self.job(ident)/'result.json'
        data=self.inst.load(path) if path.exists() else {'job_id':ident,'domain':self.domain,'unit':f'escapade-system-setup-{ident}.service','created_at':utc_now()}
        if state is not None: data['state']=state
        if phase is not None: data['phase']=phase
        data.update(extra);data['updated_at']=utc_now()
        self.inst.atomic(path,json.dumps(data,sort_keys=True))
        public={k:data[k] for k in ('job_id','domain','unit','state','phase','created_at','updated_at') if k in data}
        # This summary contains no secrets, email, raw errors or command output.
        self.inst.atomic(self.public,json.dumps(public,sort_keys=True),0o644)
        return data

    def freeze(self):
        if self.source is not None:
            self.script_digest=hashlib.sha256(self.source.encode()).hexdigest()
            return self.source
        path=Path(os.environ.get('ESCAPADE_SETUP_SCRIPT',''))
        if not path.is_file() or path.is_symlink(): raise SetupError('Cannot locate the verified installer source')
        info=path.stat()
        if info.st_uid!=0 or info.st_mode & 0o022: raise SetupError('Installer source must be root-owned and not writable by others')
        text=path.read_text()
        self.script_digest=digest(path)
        marker="<<'ESCAPADE_PYTHON'\n"
        if text.count(marker)!=1 or not text.endswith('\nESCAPADE_PYTHON\n'): raise SetupError('Invalid installer source framing')
        body=text.split(marker,1)[1].rsplit('\nESCAPADE_PYTHON\n',1)[0]
        compile(body,'frozen-setup-worker.py','exec')
        return body

    def existing_inputs(self):
        key_path=self.inst.path(BASE+'/openai-key')
        result={}
        if key_path.exists():
            self.inst.secure_dir(self.inst.path(BASE))
            info=key_path.lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o600:
                raise SetupError('Unsafe existing API credential; administrator review required')
            value=key_path.read_text()
            if not re.fullmatch(r'[A-Za-z0-9_-]+',value): raise SetupError('Invalid existing API credential')
            result['key']=value
        env=self.inst.path(BASE+'/app.env')
        if env.exists():
            match=re.search(r'^OPENAI_IMAGE_MODEL=([A-Za-z0-9._-]+)$',env.read_text(),re.MULTILINE)
            if match: result['model']=match[1]
        return result

    def launch(self):
        self.sys.identity(self.inst.root)
        with self.inst.locked('launch.lock'):
            # Refuse while a prior foreground or detached worker holds the lock.
            with self.inst.locked():
                inventory=self.inst.inspect()
                for folder in self.directory.iterdir() if self.directory.exists() else ():
                    if not re.fullmatch(r'[0-9a-f]{32}',folder.name) or folder.is_symlink():
                        raise SetupError('Unexpected setup job directory; administrator review required')
                    if not folder.joinpath('result.json').exists():
                        unit=f'escapade-system-setup-{folder.name}.service'
                        if self.sys.state(unit).get('ActiveState') in ('active','activating','deactivating'):
                            raise SetupError('An unrecognised setup job is active')
                        folder.joinpath('inputs.json').unlink(missing_ok=True)
                        self.record(folder.name,'not_started','interrupted_before_submission')
                for result_file in self.directory.glob('*/result.json') if self.directory.exists() else ():
                    data=self.inst.load(result_file)
                    unit=self.sys.state(data['unit'])
                    if data.get('state') in self.FINAL:
                        if unit.get('ActiveState') not in ('active','activating','deactivating'):
                            result_file.parent.joinpath('inputs.json').unlink(missing_ok=True)
                        continue
                    if unit.get('ActiveState') in ('active','activating','deactivating'):
                        print('Setup job already running: '+data['job_id'],flush=True)
                        return data['job_id']
                    self.record(data['job_id'],'interrupted',data.get('phase','unknown'))
                    result_file.parent.joinpath('inputs.json').unlink(missing_ok=True)
            body=self.freeze()
            # All user input completes BEFORE handing control to systemd.
            # A completed installation needs no credential input for its NO-OP.
            if inventory['complete']:
                email,key,model='','',MODEL
            else:
                email,key,model=self.prompt(self.existing_inputs())
                if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) or email.startswith('-'):
                    raise SetupError('Invalid certificate email')
                if not re.fullmatch(r'[A-Za-z0-9_-]+',key) or not re.fullmatch(r'[A-Za-z0-9._-]+',model):
                    raise SetupError('Invalid API key/model')
            self.inst.secure_dir(self.inst.state_dir)
            self.inst.secure_dir(self.directory)
            ident=uuid.uuid4().hex
            path=self.job(ident);path.mkdir(mode=0o700)
            self.inst.atomic(path/'worker.py',body)
            self.inst.atomic(path/'inputs.json',json.dumps({'domain':self.domain,'email':email,'key':key,'model':model}))
            del key
            self.inst.atomic(path/'before.json',json.dumps(inventory,sort_keys=True))
            self.inst.atomic(path/'install.log','')
            self.record(ident,'queued','waiting_for_systemd',installer_sha256=self.script_digest)
            unit=f'escapade-system-setup-{ident}.service'
            command=self.command(ident)
            try:
                self.sys.run(*command)
            except BaseException:
                # systemd may already have accepted the job if the SSH client
                # dies between submission and its response. Never cancel it.
                running=self.sys.state(unit).get('ActiveState') in ('active','activating')
                if not running:
                    self.record(ident,'not_started','submission_failed')
                    path.joinpath('inputs.json').unlink(missing_ok=True)
                raise
            print(f'System setup submitted: {ident}\nLog: {path}/install.log\nResult: {path}/result.json\nYou may disconnect SSH. Application deployment is NOT performed.',flush=True)
            return ident

    def command(self, ident):
        path=self.job(ident)
        return ('systemd-run',f'--unit=escapade-system-setup-{ident}.service','--description=Escapade system preparation',
                '--property=Type=exec','--property=User=root','--property=UMask=0077',
                '--property=LimitCORE=0','--property=UnsetEnvironment=OPENAI_API_KEY PYTHONPATH PYTHONSTARTUP PYTHONINSPECT',
                '--setenv=PATH=/usr/sbin:/usr/bin:/sbin:/bin','--setenv=LANG=C.UTF-8',
                '--property=StandardInput=null',f'--property=StandardOutput=append:{path}/install.log','--property=StandardError=inherit',
                '--property=KillMode=mixed','--property=TimeoutStopSec=180s','--property=RuntimeMaxSec=7200s','--property=Restart=no',
                f'--property=ExecStopPost=/usr/bin/python3 {path}/worker.py --finalize {ident}',
                '/usr/bin/python3',str(path/'worker.py'),'--worker',ident)

    def worker(self, ident):
        self.sys.identity(self.inst.root)
        path=self.job(ident)
        inputs=self.inst.load(path/'inputs.json')
        path.joinpath('inputs.json').unlink()
        self.domain=inputs['domain']
        self.inst=Installer(self.domain,system=self.sys,root=self.inst.root,dns=self.inst.dns,
                            prompt=lambda:(inputs['email'],inputs['key'],inputs['model']),
                            progress=lambda phase:self.phase(ident,phase))
        self.record(ident,'running','inventory')
        try:
            self.inst.atomic(path/'before-worker.json',json.dumps(self.inst.inspect(),sort_keys=True))
            self.inst.prepare()
        except BaseException as error:
            self.record(ident,'failed',error_type=type(error).__name__,error=str(error),finished_at=utc_now())
            print('SETUP STOPPED: '+str(error),file=sys.stderr,flush=True)
            raise
        else:
            self.record(ident,'succeeded','complete',finished_at=utc_now())
        finally:
            inputs.clear()
            try: self.inst.atomic(path/'after.json',json.dumps(self.inst.inspect(),sort_keys=True))
            except Exception: pass

    def phase(self,ident,phase):
        self.record(ident,'running',phase)
        print(utc_now()+' STAGE: '+phase,flush=True)

    def finalize(self,ident):
        self.sys.server_identity(self.inst.root)
        path=self.job(ident)
        data=self.inst.load(path/'result.json')
        if data.get('state') not in self.FINAL:
            state='failed' if os.environ.get('EXIT_CODE')=='exited' else 'interrupted'
            self.record(ident,state,service_result=os.environ.get('SERVICE_RESULT','unknown'),
                        exit_code=os.environ.get('EXIT_CODE',''),exit_status=os.environ.get('EXIT_STATUS',''),finished_at=utc_now())
        path.joinpath('inputs.json').unlink(missing_ok=True)

    def status(self):
        if not self.public.exists():
            if os.geteuid()==0:
                self.sys.server_identity(self.inst.root)
                if self.inst.manifest.exists():
                    saved=self.inst.load(self.inst.manifest)
                    if saved.get('schema')!=SCHEMA or saved.get('ip')!=IP:
                        raise SetupError('Unknown saved setup manifest')
                    return {'state':'succeeded','phase':'complete','domain':saved['domain'],'source':'saved_configuration_manifest','note':'Completed before background job logging was introduced'}
            return {'state':'not_started','scope':'background_jobs','note':'No recorded background job; this does not imply that system configuration is absent'}
        data=json.loads(self.public.read_text())
        age=time.time()-calendar.timegm(time.strptime(data.get('created_at',utc_now()),'%Y-%m-%dT%H:%M:%SZ'))
        if data.get('state') in ('queued','running') and not (data['state']=='queued' and age<120) and self.sys.state(data['unit']).get('ActiveState') not in ('active','activating','deactivating'):
            # Transient units do not restart an installation after reboot.
            data['state']='interrupted'
            if os.geteuid()==0:
                self.sys.server_identity(self.inst.root)
                self.record(data['job_id'],'interrupted',finished_at=utc_now())
                self.job(data['job_id']).joinpath('inputs.json').unlink(missing_ok=True)
        return data


def main():
    args=sys.argv[1:]
    def interrupted(signum, frame):
        raise SetupError(f'Interrupted by signal {signum}; restoring managed state')
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    signal.signal(signal.SIGHUP, interrupted)
    if args==['--status']:
        print(json.dumps(SetupJobs().status(),indent=2));return
    if len(args)==2 and args[0] in ('--worker','--finalize'):
        jobs=SetupJobs()
        if args[0]=='--worker': jobs.worker(args[1])
        else: jobs.finalize(args[1])
        return
    if args and args[0]=='--inspect':
        if len(args)>2: raise SetupError('Usage: --inspect [domain]')
        installer=Installer(args[1] if len(args)==2 else 'escapade.norrmobler.com')
        installer.sys.server_identity(installer.root)
        print(json.dumps(installer.inspect(),indent=2));return
    if len(args)>1: raise SetupError('Usage: prepare-system-root.sh [domain | --status | --inspect]')
    SetupJobs(args[0] if args else 'escapade.norrmobler.com').launch()


if __name__ == '__main__':
    try:
        main()
    except (SetupError, OSError, ValueError) as error:
        print(f'SETUP STOPPED: {error}', file=sys.stderr)
        sys.exit(1)

ESCAPADE_PYTHON
