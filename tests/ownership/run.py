"""Run the ownership API/worker proof and existing workflows against a fresh local database."""
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import uuid

root = Path(__file__).resolve().parents[2]
name = 'htqlhdk-ownership-test-' + uuid.uuid4().hex[:8]
runtime = root / '.codex_tmp' / name
runtime.mkdir(parents=True)
password = secrets.token_hex(24)
env = {key: value for key, value in os.environ.items() if not key.startswith('HTQLHDK_')}
env['POSTGRES_PASSWORD'] = password
dotnet = shutil.which('dotnet')
processes = []


def run(args, **options):
    result = subprocess.run(args, cwd=root, env=env, text=True, capture_output=True, **options)
    if result.returncode:
        print((result.stdout + result.stderr)[-5000:].replace(password, '[redacted]'))
        raise RuntimeError('Check failed: ' + args[0])
    return result.stdout.strip()


def free_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def start(dll, log, args=()):
    handle = (runtime / log).open('w', encoding='utf-8')
    process = subprocess.Popen([dotnet, str(root / dll), *args], cwd=root, env=env, stdout=handle, stderr=subprocess.STDOUT)
    processes.append((process, handle))
    return process


try:
    run(['docker', 'run', '-d', '--name', name, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_DB=htqlhdk_core_test_local', 'postgres:17-alpine'])
    pg_port = run(['docker', 'port', name, '5432/tcp']).splitlines()[0].rsplit(':', 1)[1]
    for attempt in range(40):
        if subprocess.run(['docker', 'exec', name, 'pg_isready', '-U', 'postgres'], capture_output=True).returncode == 0:
            break
        time.sleep(0.5)
    db = f'Host=127.0.0.1;Port={pg_port};Database=htqlhdk_core_test_local;'
    api_port, target_port = free_port(), free_port()
    env.update({'ASPNETCORE_ENVIRONMENT': 'Development', 'DOTNET_ENVIRONMENT': 'Development',
                'HTQLHDK_ENVIRONMENT': 'Local', 'HTQLHDK_SCHEMA_MODEL': 'core13', 'HTQLHDK_APP_ROOT': str(runtime),
                'HTQLHDK_DB_NAME': 'htqlhdk_core_test_local', 'HTQLHDK_DATABASE_URL': db + 'Username=ownership_app;Password=' + password,
                'HTQLHDK_DB_APP_USER': 'ownership_app', 'HTQLHDK_DB_APP_PASSWORD': password,
                'HTQLHDK_MIGRATION_DATABASE_URL': db + 'Username=postgres;Password=' + password,
                'HTQLHDK_ZAP_ENABLED': 'false', 'HTQLHDK_OWNERSHIP_PRIVATE_ORIGINS': f'http://127.0.0.1:{target_port}',
                'HTQLHDK_TEST_URL': f'http://127.0.0.1:{api_port}', 'HTQLHDK_TEST_ROOT': str(runtime),
                'HTQLHDK_TEST_DATABASE_URL': db + 'Username=ownership_app;Password=' + password,
                'HTQLHDK_OWNERSHIP_TEST_PORT': str(target_port), 'HTQLHDK_OWNERSHIP_TEST_CONTAINER': name})
    api_dll = 'src/backend/Htqlhdk.Api/bin/Release/net10.0/Htqlhdk.Api.dll'
    worker_dll = 'src/backend/Htqlhdk.Worker/bin/Release/net10.0/Htqlhdk.Worker.dll'
    run([dotnet, str(root / api_dll), '--migrate'])
    run(['docker', 'exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'htqlhdk_core_test_local'], input=(root / 'tests/fixtures/verified-assets.sql').read_text())
    run([dotnet, str(root / api_dll), '--seed-local'])
    flows = ['website-ownership.mjs'] if '--ownership-only' in sys.argv else ['http-flow.mjs', 'public-entry.mjs', 'review-workflow.mjs', 'access-management.mjs', 'raw-report-access.mjs', 'resource-context.mjs', 'website-ownership.mjs']
    for flow in flows:
        api = start(api_dll, flow + '.log', ('--urls', env['HTQLHDK_TEST_URL']))
        for attempt in range(60):
            try:
                urllib.request.urlopen(env['HTQLHDK_TEST_URL'] + '/health/ready', timeout=1)
                break
            except OSError:
                time.sleep(0.25)
        worker = start(worker_dll, 'ownership-worker.log') if flow == 'website-ownership.mjs' else None
        print(run(['node', 'tests/core13/' + flow]), flush=True)
        if worker:
            worker.terminate()
            worker.wait(timeout=10)
        api.terminate()
        api.wait(timeout=10)
        if flow == 'http-flow.mjs':
            print(run([dotnet, 'test', 'tests/Htqlhdk.Worker.Tests/Htqlhdk.Worker.Tests.csproj', '-c', 'Release', '--no-build', '--filter', 'TestCategory=DatabaseIntegration']), flush=True)
    print('PASS: fresh V004 migration, legacy workflows, database worker checks and actual file ownership verification.', flush=True)
finally:
    for process, handle in reversed(processes):
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
        handle.close()
    subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
