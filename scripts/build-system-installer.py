"""Build the single-file root installer; no server interaction."""
from pathlib import Path
root = Path(__file__).resolve().parents[1]
source = (root / 'ops/system_setup.py').read_text()
header = '''#!/usr/bin/env bash
# Generated from ops/system_setup.py by scripts/build-system-installer.py.
# Prepare ONLY the new Escapade server. Never deploy/start the application.
# Review first; run as root after DNS A=147.45.165.151, no AAAA, TCP 80/443 open.
set +x
set -euo pipefail
umask 077
ulimit -c 0
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 ESCAPADE_SETUP_SCRIPT="${BASH_SOURCE[0]}" /usr/bin/python3 - "$@" <<'ESCAPADE_PYTHON'
'''
(root / 'ops/prepare-system-root.sh').write_text(header + source + '\nESCAPADE_PYTHON\n')
