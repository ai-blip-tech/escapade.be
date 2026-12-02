"""Offline fault-injection tests. Never executes system commands or contacts DNS/ACME."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import socket
import stat
import struct
import subprocess
import tempfile
import unittest
from unittest import mock

PROJECT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('setup', PROJECT / 'ops/system_setup.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
DOMAIN = 'escapade.norrmobler.com'


class FakeDNS:
    def __init__(self, a=None, aaaa=None, failure=False):
        self.a = {m.IP} if a is None else a
        self.aaaa, self.failure = aaaa or set(), failure

    def check(self, domain):
        if self.failure or self.a != {m.IP} or self.aaaa:
            raise m.SetupError('DNS rejected')


class FakeSystem:
    def __init__(self, root):
        self.root, self.calls, self.units, self.packages = root, [], {}, set()
        self.busy, self.fail, self.failed, self.overrides = set(), None, False, False
        self.node_version = '22'
        self.package_plan = ''
        self.policy_coverage = False
        self.sudo_query = (0, 'User codex is not allowed to run sudo on ams-1-vm-tqms.\n', '')
        self.sudo_self = (1, '', 'sudo: Sorry, user codex may not run sudo on ams-1-vm-tqms.\n')
        self.extra_sudo = False

    def identity(self, root):
        assert root == self.root

    def server_identity(self, root):
        self.identity(root)

    def ports(self):
        return self.busy

    def owns_web_ports(self):
        return self.units.get(m.WEB_UNIT,{}).get('ActiveState')=='active'

    def state(self, unit):
        path = self.root / (m.UNIT_DIR + unit).lstrip('/')
        if unit not in self.units:
            self.units[unit] = {'LoadState': 'not-found', 'ActiveState': 'inactive', 'UnitFileState': '', 'FragmentPath': ''}
        state = self.units[unit]
        if path.is_symlink() and os.readlink(path) == '/dev/null':
            state.update(LoadState='masked', UnitFileState='masked', FragmentPath=m.UNIT_DIR + unit)
            return copy.deepcopy(state)
        if path.exists():
            state.update(LoadState='loaded', FragmentPath=m.UNIT_DIR + unit)
            if unit == m.APP_UNIT:
                state.update(User='codex', Group='codex')
            if not state['UnitFileState']:
                state['UnitFileState'] = 'disabled'
            if self.overrides:
                state['DropInPaths'] = '/etc/systemd/system/service.d/foreign.conf'
        elif unit in m.UNITS and state.get('FragmentPath') == m.UNIT_DIR + unit:
            state.update(LoadState='not-found', FragmentPath='')
        return copy.deepcopy(state)

    def run(self, *args, check=True):
        self.calls.append(args)
        assert not (args[:2] in (('systemctl', 'start'), ('systemctl', 'restart')) and args[-1] == m.APP_UNIT), 'Application must NEVER start'
        if self.fail and self.fail(args) and not self.failed:
            self.failed = True
            if check:
                raise m.SetupError('Injected command failure')
            return subprocess.CompletedProcess(args, 1, '', 'injected')
        out, code = '', 0
        if args[0] == 'dpkg-query':
            out = 'installed' if args[-1] in self.packages else ''
            code = 0 if out else 1
        elif args[0] == 'sudo':
            if (self.root/m.SUDOERS.lstrip('/')).exists():
                return subprocess.CompletedProcess(args,0,'User codex may run the following commands on host:\n    (root) NOSETENV: NOPASSWD: '+', '.join(m.SUDO_COMMANDS)+(', /usr/bin/id' if self.extra_sudo else ''),'')
            code, out, err = self.sudo_query
            return subprocess.CompletedProcess(args, code, out, err)
        elif args[0] == 'runuser':
            if (self.root/m.SUDOERS.lstrip('/')).exists():
                return subprocess.CompletedProcess(args,0,'User codex may run the following commands on host:\n    (root) NOSETENV: NOPASSWD: '+', '.join(m.SUDO_COMMANDS),'')
            code, out, err = self.sudo_self
            return subprocess.CompletedProcess(args, code, out, err)
        elif args[0] == 'apt-get' and '--simulate' in args:
            out = self.package_plan
        elif args[:2] == ('apt-get', 'install'):
            policy = (self.root / m.POLICY.lstrip('/')).read_text()
            assert 'exit 101' in policy and 'nginx.service' in policy
            self.policy_coverage = True
            self.packages.update(('nodejs', 'nginx', 'certbot', 'ca-certificates'))
            for unit in m.GLOBAL_UNITS:
                if self.units[unit]['LoadState'] == 'not-found':
                    self.units[unit] = {'LoadState': 'loaded', 'ActiveState': 'inactive', 'UnitFileState': 'enabled', 'FragmentPath': '/usr/lib/systemd/system/' + unit}
        elif args[0] == '/usr/bin/node':
            out = self.node_version
        elif args[0] == 'systemctl':
            action, unit = args[1], args[-1]
            if action in ('enable', 'disable', 'start', 'stop', 'reload'):
                self.state(unit)
                state = self.units[unit]
                if action in ('enable', 'disable'):
                    state['UnitFileState'] = 'enabled' if action == 'enable' else 'disabled'
                if action in ('start', 'stop'):
                    state['ActiveState'] = 'active' if action == 'start' else 'inactive'
        elif args[:2] == ('certbot', 'certonly'):
            base = self.root / (m.BASE + '/acme/live/' + DOMAIN).lstrip('/')
            base.mkdir(parents=True)
            (base / 'fullchain.pem').write_text('TEST CERTIFICATE')
            (base / 'privkey.pem').write_text('TEST PRIVATE KEY')
            (base / 'privkey.pem').chmod(0o600)
        elif args[0] == 'curl':
            out = '503'
        elif args[0]=='systemd-run':
            unit=next(a.split('=',1)[1] for a in args if a.startswith('--unit='))
            self.units[unit]={'LoadState':'loaded','ActiveState':'active','UnitFileState':'transient','FragmentPath':'/run/systemd/transient/'+unit}
        return subprocess.CompletedProcess(args, code, out, '')


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='escapade-setup-')
        self.root = Path(self.tmp.name).resolve()
        self.sys = FakeSystem(self.root)
        self.inst = m.Installer(DOMAIN, system=self.sys, dns=FakeDNS(), root=self.root,
                               prompt=lambda: ('admin@example.org', 'test-only-key', 'test-model'))

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, name, data, mode=0o600):
        path = self.inst.path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data)
        path.chmod(mode)
        return path

    def assert_no_apply(self):
        self.assertFalse(any(c[0] in ('apt-get', 'certbot') or c[:2] == ('systemctl', 'start') for c in self.sys.calls))
        self.assertFalse(self.inst.path(m.BASE).exists())

    def test_success_and_repeat_noop_preserve_https_and_secret(self):
        self.inst.prepare()
        self.assertTrue(self.sys.policy_coverage)
        first = {name: self.inst.path(name).read_bytes() for name in self.inst.file_names()}
        self.assertIn(b'listen 443 ssl;', first[m.BASE + '/nginx.conf'])
        self.sys.calls.clear()
        self.inst.prepare()
        self.assertFalse(any(c[0] in ('apt-get', 'certbot') or c[:2] in (('systemctl', 'reload'), ('systemctl', 'start'), ('systemctl', 'enable')) for c in self.sys.calls))
        self.assertEqual(first, {name: self.inst.path(name).read_bytes() for name in first})
        self.assertFalse(self.inst.pending.exists())

    def test_dns_missing(self):
        self.inst.dns = FakeDNS(failure=True)
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_wrong_a(self):
        self.inst.dns = FakeDNS(a={'203.0.113.8'})
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_multiple_a(self):
        self.inst.dns = FakeDNS(a={m.IP, '203.0.113.8'})
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_aaaa_rejected(self):
        self.inst.dns = FakeDNS(aaaa={'2001:db8::8'})
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_real_dns_checker_rejects_aaaa(self):
        resolver = m.DNS.__new__(m.DNS)
        resolver.servers = ['fake']
        resolver.query = lambda server, domain, kind: {m.IP} if kind == 1 else {'2001:db8::7'}
        with self.assertRaises(m.SetupError): resolver.check(DOMAIN)

    def test_real_dns_checker_accepts_empty_aaaa(self):
        resolver = m.DNS.__new__(m.DNS)
        resolver.servers = ['fake']
        resolver.query = lambda server, domain, kind: {m.IP} if kind == 1 else set()
        resolver.check(DOMAIN)

    def test_parallel_lock(self):
        with self.inst.locked():
            with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_unmanaged_configuration(self):
        path = self.put(m.SUDOERS, 'existing unrelated config')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertEqual(path.read_text(), 'existing unrelated config')
        self.assert_no_apply()

    def test_existing_other_nginx_config_untouched(self):
        path = self.put('/etc/nginx/sites-enabled/other.conf', 'server_name unrelated.example.org;', 0o644)
        self.inst.prepare()
        self.assertEqual(path.read_text(), 'server_name unrelated.example.org;')

    def test_domain_conflict(self):
        path = self.put('/etc/nginx/conf.d/existing.conf', 'server_name ' + DOMAIN + ';')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertEqual(path.read_text(), 'server_name ' + DOMAIN + ';')
        self.assert_no_apply()

    def test_cert_conflict(self):
        self.put('/etc/letsencrypt/renewal/' + DOMAIN + '.conf', 'existing certificate')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_busy_ports(self):
        for port in (80, 443, 4173):
            self.sys.busy = {port}
            with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_enabled_global_nginx(self):
        self.sys.units['nginx.service'] = {'LoadState': 'loaded', 'ActiveState': 'inactive', 'UnitFileState': 'enabled'}
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_foreign_unit(self):
        self.sys.units[m.APP_UNIT] = {'LoadState': 'loaded', 'ActiveState': 'inactive', 'UnitFileState': 'disabled'}
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_unexpected_dropins_rejected_before_grant(self):
        self.sys.overrides = True
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(self.inst.path(m.SUDOERS).exists())
        self.assertFalse(self.inst.path(m.BASE).exists())
        self.assertFalse(any(c[:2] == ('systemctl', 'start') and c[-1] == m.WEB_UNIT for c in self.sys.calls))

    def test_existing_policy_restored(self):
        original = '#!/bin/sh\nexit 0\n'
        path = self.put(m.POLICY, original, 0o755)
        self.inst.prepare()
        self.assertEqual(path.read_text(), original)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o755)

    def test_existing_policy_symlink_restored(self):
        target = self.put('/usr/local/sbin/existing-policy', '#!/bin/sh\nexit 0\n', 0o755)
        path = self.inst.path(m.POLICY)
        path.parent.mkdir(parents=True)
        path.symlink_to(target)
        self.inst.prepare()
        self.assertTrue(path.is_symlink())
        self.assertEqual(path.resolve(), target.resolve())

    def test_apt_failure_restores_policy_and_state(self):
        path = self.put(m.POLICY, '#!/bin/sh\nexit 0\n', 0o755)
        self.sys.fail = lambda c: c[:2] == ('apt-get', 'install')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertEqual(path.read_text(), '#!/bin/sh\nexit 0\n')
        self.assertFalse(self.inst.pending.exists())
        self.assertFalse(self.inst.path(m.BASE).exists())

    def test_upgrade_plan_rejected(self):
        self.sys.package_plan = 'Inst existing-package [1.0] (2.0 Ubuntu)\n'
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(any(c[:2] == ('apt-get', 'install') for c in self.sys.calls))
        self.assertFalse(self.inst.pending.exists())

    def test_certbot_failure_rollback_and_retry(self):
        self.sys.fail = lambda c: c[:2] == ('certbot', 'certonly')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(self.inst.pending.exists())
        for name in (*m.MANAGED, *m.AUX): self.assertFalse(self.inst.path(name).exists(), name)
        self.sys.fail = None
        self.inst.prepare()
        self.assertTrue(self.inst.manifest.exists())

    def test_tls_candidate_failure_rollback(self):
        self.sys.fail = lambda c: c[0] == 'nginx' and c[-1].endswith('candidate.conf')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(self.inst.path(m.BASE).exists())
        self.assertFalse(self.inst.manifest.exists())

    def test_enable_failure_restores_web_state(self):
        self.sys.fail = lambda c: c[:2] == ('systemctl', 'enable') and c[-1] == m.WEB_UNIT
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertNotEqual(self.sys.state(m.WEB_UNIT)['ActiveState'], 'active')
        self.assertFalse(self.inst.manifest.exists())

    def test_changed_managed_config_is_preserved(self):
        self.inst.prepare()
        path = self.inst.path(m.BASE + '/nginx.conf')
        path.write_text('manual admin change')
        self.sys.calls.clear()
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertEqual(path.read_text(), 'manual admin change')
        self.assertFalse(any(c[0] == 'apt-get' for c in self.sys.calls))

    def test_secret_permissions_and_no_env_key(self):
        self.inst.prepare()
        self.assertEqual(stat.S_IMODE(self.inst.path(m.BASE + '/openai-key').stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.inst.path(m.BASE).stat().st_mode), 0o700)
        env = self.inst.path(m.BASE + '/app.env').read_text()
        unit = self.inst.path(m.UNIT_DIR + m.APP_UNIT).read_text()
        self.assertNotIn('test-only-key', env)
        self.assertIn('LoadCredential=openai-key:', unit)
        self.assertNotIn('test-only-key', repr(self.sys.calls))

    def test_recovery_after_abrupt_interruption(self):
        # Create durable journal and partial files, as if process was killed
        # without executing its exception handler. Next invocation recovers it.
        self.inst.preflight()
        self.inst.begin()
        self.inst.atomic(self.inst.path(m.BASE + '/openai-key'), 'partial-test-key')
        self.inst.atomic(self.inst.path(m.POLICY), self.inst.policy_text(False), 0o755)
        self.inst.tx = None
        self.inst.prepare()
        self.assertTrue(self.inst.manifest.exists())
        self.assertFalse(self.inst.path(m.POLICY).exists())

    def test_recovery_runs_even_when_dns_is_lost(self):
        self.inst.preflight()
        self.inst.begin()
        self.inst.atomic(self.inst.path(m.POLICY), self.inst.policy_text(False), 0o755)
        self.inst.tx = None
        self.inst.dns = FakeDNS(failure=True)
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertTrue(self.inst.pending.exists())
        self.assertFalse(self.inst.path(m.POLICY).exists())

    def test_sudo_exact_commands(self):
        policy = self.inst.configs('model')[m.SUDOERS][0]
        self.assertNotIn('*', policy)
        self.assertNotIn('/bin/sh', policy)
        self.assertNotIn('daemon-reload', policy)
        self.assertNotIn('nginx', policy)
        self.assertIn('NOPASSWD: NOSETENV:', policy)
        self.assertIn('--no-pager --unit=room-configurator.service --lines=200', policy)

    def test_unsafe_symlink(self):
        path = self.inst.path(m.BASE)
        path.parent.mkdir(parents=True)
        path.symlink_to(self.root / 'elsewhere')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_old_runtime_not_upgraded(self):
        self.sys.node_version = '20'
        self.sys.packages.add('nodejs')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(self.inst.path(m.BASE).exists())
        self.assert_no_apply()

    def test_invalid_input_before_install(self):
        self.inst.prompt = lambda: ('bad-email', 'test-key', 'model')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_package_removal_plan_rejected(self):
        self.sys.package_plan = 'Remv important-existing-package [1.0]\n'
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(any(c[:2] == ('apt-get', 'install') for c in self.sys.calls))

    def test_existing_shared_timer_not_changed(self):
        self.sys.units['certbot.timer'] = {'LoadState': 'loaded', 'ActiveState': 'active', 'UnitFileState': 'enabled'}
        self.inst.prepare()
        self.assertFalse(any(c[0] == 'systemctl' and c[-1] == 'certbot.timer' for c in self.sys.calls))

    def test_repeat_with_deployed_app_is_noop(self):
        self.inst.prepare()
        self.put(m.APP + '/current/server.mjs', 'existing live application')
        self.sys.units[m.APP_UNIT]['ActiveState'] = 'active'
        self.sys.calls.clear()
        self.inst.prepare()
        self.assertFalse(any(c[:2] in (('systemctl', 'start'), ('systemctl', 'stop'), ('systemctl', 'reload')) for c in self.sys.calls))

    def test_committed_journal_cleanup(self):
        self.inst.prepare()
        self.inst.atomic(self.inst.pending, json.dumps({'committed': True}))
        self.inst.state_dir.joinpath('backup').mkdir(mode=0o700)
        self.inst.prepare()
        self.assertFalse(self.inst.pending.exists())
        self.assertTrue(self.inst.manifest.exists())

    def test_interrupted_snapshot_cleanup(self):
        self.inst.secure_dir(self.inst.state_dir)
        self.inst.atomic(self.inst.preparing, json.dumps({'schema': m.SCHEMA, 'domain': DOMAIN, 'phase': 'snapshots-only'}))
        self.inst.state_dir.joinpath('backup').mkdir(mode=0o700)
        self.inst.prepare()
        self.assertTrue(self.inst.manifest.exists())

    def test_failed_recovery_retains_journal_for_retry(self):
        original = self.sys.run
        def failing(*args, check=True):
            if args[:2] == ('certbot', 'certonly'):
                raise m.SetupError('certificate failed')
            if args[:2] == ('systemctl', 'stop') and args[-1] == m.WEB_UNIT:
                return subprocess.CompletedProcess(args, 1, '', '')
            return original(*args, check=check)
        self.sys.run = failing
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertTrue(self.inst.pending.exists())
        self.sys.run = original
        self.inst.prepare()
        self.assertFalse(self.inst.pending.exists())
        self.assertTrue(self.inst.manifest.exists())

    def test_generated_installer_matches_source(self):
        script = (PROJECT / 'ops/prepare-system-root.sh').read_text()
        body = script.split("<<'ESCAPADE_PYTHON'\n", 1)[1].rsplit('\nESCAPADE_PYTHON\n', 1)[0]
        self.assertEqual(body, (PROJECT / 'ops/system_setup.py').read_text())

    def test_new_package_default_services_remain_masked(self):
        self.inst.prepare()
        for unit in m.GLOBAL_UNITS:
            path = self.inst.path(m.UNIT_DIR + unit)
            self.assertTrue(path.is_symlink())
            self.assertEqual(os.readlink(path), '/dev/null')
        self.inst.verify_package_masks()

    def test_package_masks_survive_failed_install(self):
        self.sys.fail = lambda c: c[:2] == ('apt-get', 'install')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.inst.verify_package_masks()
        self.assertEqual(self.sys.state('nginx.service')['UnitFileState'], 'masked')

    def test_root_empty_listing_exit_zero_is_not_conflict(self):
        self.inst.prepare()
        self.assertTrue(self.inst.manifest.exists())

    def test_real_existing_sudo_rule_blocks_before_install(self):
        self.sys.sudo_query = (0, 'User codex may run the following commands on ams-1-vm-tqms:\n    (root) NOPASSWD: /usr/bin/id\n', '')
        with self.assertRaisesRegex(m.SetupError, 'already has sudo rules'):
            self.inst.prepare()
        self.assert_no_apply()

    def test_ambiguous_sudo_failure_blocks_before_install(self):
        self.sys.sudo_query = (1, '', 'sudo: unable to initialize policy plugin')
        with self.assertRaisesRegex(m.SetupError, 'Cannot safely determine'):
            self.inst.prepare()
        self.assert_no_apply()

    def test_crosscheck_disagreement_blocks_before_install(self):
        self.sys.sudo_self = (0, 'User codex may run the following commands on ams-1-vm-tqms:\n    (ALL) ALL\n', '')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assert_no_apply()

    def test_sudoers_syntax_failure_blocks_before_queries(self):
        self.sys.fail = lambda c: c[0] == 'visudo' and c[-1] == '/etc/sudoers'
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertFalse(any(c[0] == 'sudo' for c in self.sys.calls))
        self.assert_no_apply()


class SudoListingTests(unittest.TestCase):
    def result(self, code, out='', err=''):
        return subprocess.CompletedProcess(('sudo', '-n', '-l', '-U', 'codex'), code, out, err)

    def test_sudo_rs_root_denial_returns_zero(self):
        m.require_no_codex_sudo(self.result(0, 'User codex is not allowed to run sudo on ams-1-vm-tqms.\n'))

    def test_classic_denial_nonzero(self):
        m.require_no_codex_sudo(self.result(1, 'User codex is not allowed to run sudo on host.example.org.\n'))

    def test_self_denial_on_stderr(self):
        m.require_no_codex_sudo(self.result(1, err='sudo: Sorry, user codex may not run sudo on ams-1-vm-tqms.\n'))

    def test_real_full_and_limited_rules_rejected(self):
        for grant in ('(ALL : ALL) ALL', '(root) NOPASSWD: /usr/bin/id'):
            with self.assertRaisesRegex(m.SetupError, 'already has sudo rules'):
                m.require_no_codex_sudo(self.result(0, 'User codex may run the following commands on host:\n    ' + grant))

    def test_empty_output_never_proves_no_permissions(self):
        for code in (0, 1, 2, -15):
            with self.assertRaises(m.SetupError): m.require_no_codex_sudo(self.result(code))

    def test_denial_plus_diagnostic_is_rejected(self):
        denial = 'User codex is not allowed to run sudo on host.\n'
        for error in ('sudo: parse error in /etc/sudoers', 'sudo: unable to resolve host', 'sudo: error initializing policy plugin'):
            with self.assertRaises(m.SetupError): m.require_no_codex_sudo(self.result(0, denial, error))

    def test_password_required_is_not_a_clean_denial(self):
        with self.assertRaises(m.SetupError): m.require_no_codex_sudo(self.result(1, err='sudo: a password is required'))

    def test_other_user_denial_is_rejected(self):
        with self.assertRaises(m.SetupError): m.require_no_codex_sudo(self.result(0, 'User someone is not allowed to run sudo on host.'))

    def test_command_or_list_permission_denial_is_not_empty_policy(self):
        with self.assertRaises(m.SetupError):
            m.require_no_codex_sudo(self.result(1, err="sudo: Sorry, user codex is not allowed to execute 'list' as codex on host."))

    def test_unrecognized_or_mixed_output_is_rejected(self):
        for text in ('Unexpected response', 'User codex is not allowed to run sudo on host.\n(root) ALL', 'User codex is not allowed to run sudo on host.\nUser codex may run the following commands on host:\n(root) ALL'):
            with self.assertRaises(m.SetupError): m.require_no_codex_sudo(self.result(0, text))

    def test_abnormal_exit_rejected_even_with_denial(self):
        with self.assertRaises(m.SetupError):
            m.require_no_codex_sudo(self.result(2, 'User codex is not allowed to run sudo on host.'))


class DetachedJobTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='escapade-jobs-')
        self.root=Path(self.tmp.name).resolve()
        self.system=FakeSystem(self.root)
        self.jobs=m.SetupJobs(system=self.system,root=self.root,dns=FakeDNS(),
                              prompt=lambda existing:('admin@example.org','job-disposable-key','test-model'),
                              source=(PROJECT/'ops/system_setup.py').read_text())

    def tearDown(self): self.tmp.cleanup()

    def test_detached_command_has_no_ssh_or_tty_dependency(self):
        ident=self.jobs.launch()
        command=self.jobs.command(ident)
        self.assertIn('--property=StandardInput=null',command)
        self.assertIn('--property=Type=exec',command)
        for flag in ('--pty','--pipe','--wait','--scope','--user'): self.assertNotIn(flag,command)
        self.assertIn('--property=StandardOutput=append:'+str(self.jobs.job(ident)/'install.log'),command)
        self.assertNotIn('job-disposable-key',' '.join(command))
        self.assertEqual(stat.S_IMODE((self.jobs.job(ident)/'inputs.json').stat().st_mode),0o600)
        self.assertEqual(stat.S_IMODE(self.jobs.job(ident).stat().st_mode),0o700)
        self.assertNotIn('job-disposable-key',self.jobs.public.read_text())
        self.assertFalse(any(c[0]=='apt-get' for c in self.system.calls))

    def test_frozen_source_survives_launcher_file_removal(self):
        ident=self.jobs.launch()
        self.jobs.source=None
        self.assertEqual((self.jobs.job(ident)/'worker.py').read_text(),(PROJECT/'ops/system_setup.py').read_text())
        self.jobs.worker(ident)
        self.assertEqual(self.jobs.inst.load(self.jobs.job(ident)/'result.json')['state'],'succeeded')
        self.assertFalse((self.jobs.job(ident)/'inputs.json').exists())
        for name in ('before.json','before-worker.json','after.json','install.log'):
            self.assertTrue((self.jobs.job(ident)/name).exists())

    def test_duplicate_launch_returns_running_job_without_prompt(self):
        first=self.jobs.launch()
        self.jobs.prompt=lambda existing: self.fail('Must not prompt while job is running')
        self.assertEqual(self.jobs.launch(),first)

    def test_submission_failure_preserves_result_and_removes_secret(self):
        self.system.fail=lambda c:c[0]=='systemd-run'
        with self.assertRaises(m.SetupError): self.jobs.launch()
        ident=json.loads(self.jobs.public.read_text())['job_id']
        self.assertEqual(self.jobs.inst.load(self.jobs.job(ident)/'result.json')['state'],'not_started')
        self.assertFalse((self.jobs.job(ident)/'inputs.json').exists())

    def test_failure_is_durable_and_public_summary_has_no_raw_error(self):
        ident=self.jobs.launch()
        self.system.fail=lambda c:c[:2]==('certbot','certonly')
        with self.assertRaises(m.SetupError): self.jobs.worker(ident)
        data=self.jobs.inst.load(self.jobs.job(ident)/'result.json')
        self.assertEqual(data['state'],'failed')
        self.assertIn('finished_at',data)
        self.assertNotIn('error',json.loads(self.jobs.public.read_text()))
        self.assertFalse((self.jobs.job(ident)/'inputs.json').exists())

    def test_exec_stop_post_records_abrupt_exit(self):
        ident=self.jobs.launch()
        with mock.patch.dict(os.environ,{'SERVICE_RESULT':'signal','EXIT_CODE':'killed','EXIT_STATUS':'9'}):
            self.jobs.finalize(ident)
        data=self.jobs.inst.load(self.jobs.job(ident)/'result.json')
        self.assertEqual(data['state'],'interrupted')
        self.assertEqual(data['exit_status'],'9')
        self.assertFalse((self.jobs.job(ident)/'inputs.json').exists())

    def test_finalizer_does_not_replace_success(self):
        ident=self.jobs.launch();self.jobs.worker(ident)
        self.jobs.finalize(ident)
        self.assertEqual(self.jobs.inst.load(self.jobs.job(ident)/'result.json')['state'],'succeeded')

    def test_reboot_status_is_interrupted_without_restarting_installation(self):
        ident=self.jobs.launch()
        self.jobs.record(ident,'running',created_at='2000-01-01T00:00:00Z')
        self.system.units[f'escapade-system-setup-{ident}.service']['ActiveState']='inactive'
        self.system.calls.clear()
        self.assertEqual(self.jobs.status()['state'],'interrupted')
        self.assertFalse(any(c[0] in ('apt-get','systemd-run') for c in self.system.calls))

    def test_inventory_is_read_only_and_contains_no_key(self):
        before=set(self.root.rglob('*'))
        report=self.jobs.inst.inspect()
        self.assertEqual(set(self.root.rglob('*')),before)
        self.assertIn('packages',report)
        self.assertIn('services',report)
        self.assertFalse(any(c[:2]==('systemctl','start') for c in self.system.calls))

    def test_inspection_before_setup_does_not_assume_clean_packages(self):
        self.system.packages.add('nodejs')
        report=self.jobs.inst.inspect()
        self.assertEqual(report['packages']['nodejs'],'installed')
        self.assertEqual(report['packages']['nginx'],'not installed')

    def test_orphaned_pre_submission_secret_is_removed_on_next_launch(self):
        self.jobs.inst.secure_dir(self.jobs.inst.state_dir)
        self.jobs.inst.secure_dir(self.jobs.directory)
        ident='a'*32
        folder=self.jobs.job(ident);folder.mkdir(mode=0o700)
        self.jobs.inst.atomic(folder/'inputs.json','{"key":"orphaned-disposable-key"}')
        self.jobs.launch()
        self.assertFalse((folder/'inputs.json').exists())
        self.assertEqual(self.jobs.inst.load(folder/'result.json')['state'],'not_started')


class PartialResumeTests(unittest.TestCase):
    setUp=SetupTests.setUp
    tearDown=SetupTests.tearDown
    def make_tls_partial(self):
        self.sys.fail=lambda c:c[:2]==('certbot','renew')
        original=self.inst.restore
        self.inst.restore=lambda state: (_ for _ in ()).throw(OSError('simulated power loss before rollback'))
        with self.assertRaises(OSError): self.inst.prepare()
        self.inst.restore=original
        self.sys.fail=None
        self.sys.busy={80,443}
        self.inst=m.Installer(DOMAIN,system=self.sys,root=self.root,dns=FakeDNS(),prompt=lambda:('admin@example.org','unused-new-key','ignored-model'))

    def test_resume_reuses_live_https_and_certificate(self):
        self.make_tls_partial()
        conf=self.inst.path(m.BASE+'/nginx.conf').read_bytes()
        cert=self.inst.path(m.BASE+'/acme/live/'+DOMAIN+'/fullchain.pem').read_bytes()
        self.sys.calls.clear()
        self.inst.prepare()
        self.assertEqual(self.inst.path(m.BASE+'/nginx.conf').read_bytes(),conf)
        self.assertEqual(self.inst.path(m.BASE+'/acme/live/'+DOMAIN+'/fullchain.pem').read_bytes(),cert)
        self.assertFalse(any(c[:2]==('certbot','certonly') for c in self.sys.calls))
        self.assertFalse(any(c[:2] in (('systemctl','stop'),('systemctl','restart'),('systemctl','reload')) and c[-1]==m.WEB_UNIT for c in self.sys.calls))

    def test_modified_partial_is_not_overwritten_or_rolled_back(self):
        self.make_tls_partial()
        path=self.inst.path(m.BASE+'/nginx.conf');path.write_text('manual administrator change')
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertEqual(path.read_text(),'manual administrator change')
        self.assertTrue(self.inst.pending.exists())

    def test_resume_rejects_extra_sudo_permissions(self):
        self.make_tls_partial()
        self.inst.atomic(self.inst.path(m.SUDOERS),self.inst.configs('test-model')[m.SUDOERS][0],0o440)
        self.sys.extra_sudo=True
        with self.assertRaises(m.SetupError): self.inst.prepare()
        self.assertTrue(self.inst.pending.exists())

    def test_valid_manifest_cleans_old_uncommitted_journal(self):
        self.make_tls_partial()
        old=self.inst.load(self.inst.pending)
        self.inst.prepare()
        self.inst.atomic(self.inst.pending,json.dumps(old))
        self.inst.state_dir.joinpath('backup').mkdir(mode=0o700)
        self.inst.prepare()
        self.assertFalse(self.inst.pending.exists())
        self.assertFalse(self.inst.state_dir.joinpath('backup').exists())


class DNSTests(unittest.TestCase):
    def packet(self, kind, address=None, flags=0x8180):
        labels = b''.join(bytes([len(x)]) + x.encode() for x in DOMAIN.split('.')) + b'\0'
        question = labels + struct.pack('!HH', kind, 1)
        answer = b''
        if address:
            payload = socket.inet_pton(socket.AF_INET if kind == 1 else socket.AF_INET6, address)
            answer = b'\xc0\x0c' + struct.pack('!HHIH', kind, 1, 60, len(payload)) + payload
        return struct.pack('!6H', 123, flags, 1, int(bool(address)), 0, 0) + question + answer

    def test_a_wire(self):
        self.assertEqual(m.DNS.parse(self.packet(1, m.IP), 123, DOMAIN, 1), {m.IP})

    def test_empty_aaaa_wire(self):
        self.assertEqual(m.DNS.parse(self.packet(28), 123, DOMAIN, 28), set())

    def test_aaaa_wire(self):
        self.assertEqual(m.DNS.parse(self.packet(28, '2001:db8::7'), 123, DOMAIN, 28), {'2001:db8::7'})

    def test_nxdomain_and_servfail(self):
        for flags in (0x8183, 0x8182):
            with self.assertRaises(m.SetupError): m.DNS.parse(self.packet(1, flags=flags), 123, DOMAIN, 1)

    def test_truncated_or_wrong_id(self):
        for packet, ident in ((self.packet(1)[:8], 123), (self.packet(1), 124), (self.packet(1, flags=0x8380), 123)):
            with self.assertRaises(m.SetupError): m.DNS.parse(packet, ident, DOMAIN, 1)

    def test_compression_loop(self):
        with self.assertRaises(m.SetupError): m.DNS.name(b'\xc0\x00', 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
