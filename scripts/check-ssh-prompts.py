"""Read-only prompt probes: local PTYs and optional SSH PTY on the Escapade host.

Exercises ONLY Installer.ask(), never prepare(), root access or package commands.
API-key input is a disposable test string; it must not occur in the transcript.
The Python source is supplied by heredoc/pipe, matching the root shell installer.
"""
import argparse
import base64
import errno
import os
from pathlib import Path
import pty
import select
import shlex
import signal
import subprocess
import sys
import termios
import time
import unittest
import zlib

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / 'ops/system_setup.py').read_text()
KEY = 'disposable-hidden-prompt-probe'
EMAIL_PROMPT = b'Email for Let'
KEY_PROMPT = b'API key (hidden, not exported): '
MODEL_PROMPT = b'Image model ['


def payload(mode='normal', model='gpt-image-2.5-sunburst'):
    encoded=base64.b64encode(zlib.compress(SOURCE.encode())).decode()
    body = f"import os,signal,termios,warnings,base64,zlib\nns={{'__name__':'prompt_probe'}}\nexec(compile(zlib.decompress(base64.b64decode({encoded!r})),'system_setup.py','exec'),ns)\n"
    body += """
def tty_flags():
    fd=os.open('/dev/tty',os.O_RDONLY|os.O_NOCTTY)
    try: return termios.tcgetattr(fd)
    finally: os.close(fd)
original=tty_flags()
assert not os.isatty(0), 'source stdin must be separate from the interactive tty'
def interrupted(signum,frame):
    raise ns['SetupError']('probe interrupt')
signal.signal(signal.SIGINT,interrupted)
"""
    if mode == 'legacy':
        return body + """
try:
    with open('/dev/tty','r+') as tty: pass
except Exception as error:
    assert 'not seekable' in str(error),str(error)
    print('LEGACY_SEEK_ERROR_REPRODUCED',flush=True)
else:
    raise AssertionError('Legacy failure did not reproduce')
"""
    if mode == 'fallback':
        body += """
def fallback(*args,**kwargs):
    warnings.warn('Echo control unavailable in probe',ns['getpass'].GetPassWarning)
    raise AssertionError('Unprotected fallback must never read stdin')
ns['getpass'].getpass=fallback
"""
    body += """
try:
    email,key,model=ns['Installer'].ask(REUSE_INPUTS)
except ns['SetupError']:
    assert tty_flags()==original,'terminal flags not restored after abort'
    print('PROMPT_ABORTED_FLAGS_RESTORED',flush=True)
"""
    body += f"""
else:
    assert {mode!r} in ('normal','reuse'),'Expected prompt abort'
    assert (email,key,model)==('probe@example.org',{KEY!r},{model!r})
    assert 'OPENAI_API_KEY' not in os.environ
    assert tty_flags()==original,'terminal flags not restored'
    print('PROMPT_OK_FLAGS_RESTORED_NO_ENV_KEY',flush=True)
"""
    reuse={'key':KEY,'model':model} if mode=='reuse' else False
    return body.replace('REUSE_INPUTS',repr(reuse))


class Session:
    def __init__(self, program, ssh_key=None):
        self.data = b''
        self.local = ssh_key is None
        if self.local:
            read_fd, write_fd = os.pipe()
            self.pid, self.fd = pty.fork()
            if self.pid == 0:
                os.close(write_fd)
                os.dup2(read_fd, 0)
                if read_fd != 0: os.close(read_fd)
                os.execve(sys.executable, [sys.executable, '-'], {'PATH': os.environ.get('PATH','/usr/bin:/bin'), 'LANG':'C.UTF-8'})
            os.close(read_fd)
            try:
                data = program.encode()
                while data:
                    count = os.write(write_fd, data)
                    data = data[count:]
            finally:
                os.close(write_fd)
            self.process = None
        else:
            remote = "/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 /usr/bin/python3 - <<'ESCAPADE_PROMPT_PROBE'\n" + program + '\nESCAPADE_PROMPT_PROBE\n'
            self.process = subprocess.Popen(['ssh','-tt','-i',ssh_key,'-o','IdentitiesOnly=yes','-o','BatchMode=yes',
                                             '-o','ConnectTimeout=10','-o','StrictHostKeyChecking=yes',
                                             'codex@147.45.165.151',remote],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            self.fd = self.process.stdout.fileno()

    def read_until(self, expected, timeout=15):
        deadline = time.monotonic() + timeout
        while expected not in self.data:
            remaining = deadline-time.monotonic()
            if remaining <= 0:
                raise AssertionError(f'Timeout waiting for {expected!r}: {self.data!r}')
            ready,_,_ = select.select([self.fd],[],[],remaining)
            if not ready: continue
            try: chunk = os.read(self.fd,4096)
            except OSError as error:
                if error.errno != errno.EIO: raise
                chunk = b''
            if not chunk:
                raise AssertionError(f'Process ended before {expected!r}: {self.data!r}')
            self.data += chunk

    def send(self, value):
        if self.local: os.write(self.fd,value)
        else:
            self.process.stdin.write(value)
            self.process.stdin.flush()

    def finish(self):
        deadline = time.monotonic()+10
        while time.monotonic()<deadline:
            if self.local:
                pid, status = os.waitpid(self.pid,os.WNOHANG)
                if pid:
                    self.pid = None
                    assert os.waitstatus_to_exitcode(status)==0, self.data
                    return
            else:
                result = self.process.poll()
                if result is not None:
                    assert result==0,self.data
                    return
            time.sleep(.02)
        raise AssertionError('Prompt process did not exit')

    def close(self):
        if self.local:
            os.close(self.fd)
            if self.pid is not None:
                try: os.kill(self.pid,signal.SIGKILL)
                except ProcessLookupError: pass
                os.waitpid(self.pid,0)
        else:
            if self.process.poll() is None:
                self.process.kill()
                self.process.wait(timeout=5)
            self.process.stdin.close()
            self.process.stdout.close()


def probe(mode='normal', model='gpt-image-2.5-sunburst', ssh_key=None):
    session = Session(payload(mode,model),ssh_key=ssh_key)
    try:
        if mode == 'legacy':
            session.read_until(b'LEGACY_SEEK_ERROR_REPRODUCED')
        else:
            session.read_until(EMAIL_PROMPT)
            session.send(b'\x04' if mode=='email_eof' else b'probe@example.org\n')
            if mode not in ('email_eof','fallback'):
                if mode!='reuse':
                    session.read_until(KEY_PROMPT)
                    if session.local:
                        assert not termios.tcgetattr(session.fd)[3] & termios.ECHO,'API key echo is enabled'
                    session.send(b'\x03' if mode=='interrupt' else b'\x04' if mode=='key_eof' else KEY.encode()+b'\n')
                if mode in ('normal','reuse'):
                    session.read_until(MODEL_PROMPT)
                    if session.local:
                        assert termios.tcgetattr(session.fd)[3] & termios.ECHO,'Echo was not restored before model input'
                    session.send((model if model!='gpt-image-2.5-sunburst' else '').encode()+b'\n')
            expected = b'PROMPT_OK_FLAGS_RESTORED_NO_ENV_KEY' if mode in ('normal','reuse') else b'PROMPT_ABORTED_FLAGS_RESTORED'
            session.read_until(expected)
            assert KEY.encode() not in session.data,'The test API key leaked into terminal output'
        session.finish()
    finally:
        session.close()


class PromptTests(unittest.TestCase):
    def test_legacy_error_reproduced(self): probe('legacy')
    def test_heredoc_stdin_and_hidden_key_default_model(self): probe()
    def test_custom_model(self): probe(model='prompt-test-model')
    def test_existing_credential_is_reused_without_exposing_it(self): probe('reuse',model='existing-model')
    def test_email_eof_is_safe(self): probe('email_eof')
    def test_key_eof_restores_echo(self): probe('key_eof')
    def test_ctrl_c_restores_echo(self): probe('interrupt')
    def test_echo_fallback_is_forbidden(self): probe('fallback')
    def test_no_tty_fails_without_reading_stdin(self):
        code = f"ns={{'__name__':'probe'}};exec(compile({SOURCE!r},'system_setup.py','exec'),ns)\ntry: ns['Installer'].ask()\nexcept ns['SetupError']: print('NO_TTY_REFUSED')\nelse: raise AssertionError('Expected refusal')\n"
        result = subprocess.run([sys.executable,'-'],input=code,text=True,capture_output=True,start_new_session=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('NO_TTY_REFUSED',result.stdout)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--ssh-key',help='Optional read-only SSH prompt probe as codex on 147.45.165.151')
    args=parser.parse_args()
    if args.ssh_key:
        probe(ssh_key=args.ssh_key)
        print('PASS: real SSH PTY + heredoc stdin, email/model input, hidden disposable key, restored terminal flags; no installation.')
    else:
        unittest.main(argv=[sys.argv[0]],verbosity=2)
