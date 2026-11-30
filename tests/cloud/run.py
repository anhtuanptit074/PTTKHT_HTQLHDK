"""Isolated PostgreSQL + Adobe S3Mock test. Requires Python, .NET and Docker."""
import base64
import http.cookiejar
import urllib.error
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import time
import urllib.request
import uuid

root = Path(__file__).resolve().parents[2]
suffix = uuid.uuid4().hex[:8]
postgres = 'htqlhdk-test-pg-' + suffix
s3mock = 'htqlhdk-test-s3-' + suffix
containers = []
api = None
api_log = None


def run(args, capture=True):
    result = subprocess.run(args, cwd=root, text=True, capture_output=capture, check=False)
    if result.returncode:
        if capture:
            print(result.stderr[-2000:])
        raise RuntimeError('Command failed: ' + args[0])
    return result.stdout.strip() if capture else None


def port(name, service):
    value = run(['docker', 'port', name, service]).splitlines()[0]
    return value.rsplit(':', 1)[1]


try:
    pg_password = secrets.token_hex(24)
    app_password = secrets.token_hex(24)
    s3_password = secrets.token_hex(24)
    containers.append(postgres)
    run(['docker', 'run', '-d', '--name', postgres, '-p', '127.0.0.1::5432',
         '-e', 'POSTGRES_DB=htqlhdk_cloud_test', '-e', 'POSTGRES_PASSWORD=' + pg_password,
         'postgres:17-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73'])
    containers.append(s3mock)
    # Only an ephemeral test fixture. Production storage is an external private bucket.
    run(['docker', 'run', '-d', '--name', s3mock, '-p', '127.0.0.1::9090',
         'adobe/s3mock@sha256:ab01a6946750f451ca215a47e91030695b260e4003b8a5a6201d25029b8fca92'])
    pg_port = port(postgres, '5432/tcp')
    s3_endpoint = 'http://127.0.0.1:' + port(s3mock, '9090/tcp')
    for attempt in range(60):
        ready = subprocess.run(['docker', 'exec', postgres, 'pg_isready', '-U', 'postgres', '-d', 'htqlhdk_cloud_test'], capture_output=True).returncode == 0
        try:
            with urllib.request.urlopen(s3_endpoint + '/favicon.ico', timeout=2) as response:
                ready = ready and response.status == 200
        except OSError:
            ready = False
        if ready:
            break
        time.sleep(1)
    else:
        raise RuntimeError('Test containers did not become ready.')
    os.environ.update({
        'HTQLHDK_CLOUD_TEST_ENABLED': 'true', 'HTQLHDK_ENVIRONMENT': 'Production',
        'HTQLHDK_SCHEMA_MODEL': 'core13', 'HTQLHDK_APP_ROOT': str(root),
        'HTQLHDK_MIGRATION_DATABASE_URL': f'Host=127.0.0.1;Port={pg_port};Database=htqlhdk_cloud_test;Username=postgres;Password={pg_password};SSL Mode=Disable',
        'HTQLHDK_DATABASE_URL': f'Host=127.0.0.1;Port={pg_port};Database=htqlhdk_cloud_test;Username=cloud_test_app;Password={app_password};SSL Mode=Disable',
        'HTQLHDK_DB_APP_USER': 'cloud_test_app', 'HTQLHDK_DB_APP_PASSWORD': app_password,
        'HTQLHDK_BOOTSTRAP_ADMIN_USERNAME': 'admin', 'HTQLHDK_BOOTSTRAP_ADMIN_PASSWORD': secrets.token_hex(24),
        'HTQLHDK_STORAGE_PROVIDER': 'S3', 'HTQLHDK_ENCRYPTION_KEY_BASE64': base64.b64encode(secrets.token_bytes(32)).decode(),
        'HTQLHDK_S3_ENDPOINT': s3_endpoint, 'HTQLHDK_S3_REGION': 'us-east-1',
        'HTQLHDK_S3_BUCKET': 'cloud-test', 'HTQLHDK_S3_PREFIX': suffix,
        'HTQLHDK_S3_ACCESS_KEY_ID': 'cloud-test', 'HTQLHDK_S3_SECRET_ACCESS_KEY': s3_password,
    })
    dotnet = shutil.which('dotnet') or str(Path(os.environ['DOTNET_ROOT']) / ('dotnet.exe' if os.name == 'nt' else 'dotnet'))
    # dotnet test only builds test dependencies on a clean Linux runner; build
    # the API explicitly before launching it for the HTTP/restart checks.
    run([dotnet, 'build', 'HTQLHDK.slnx', '-c', 'Release', '-m:1'], capture=False)
    run([dotnet, 'test', 'HTQLHDK.slnx', '-c', 'Release', '--no-build', '-m:1',
         '--filter', 'TestCategory=CloudIntegration'], capture=False)
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        api_port = listener.getsockname()[1]
    url = f'http://127.0.0.1:{api_port}'
    environment = os.environ.copy()
    environment['ASPNETCORE_ENVIRONMENT'] = 'Development'  # Loopback-only HTTP fixture.
    environment['DOTNET_ENVIRONMENT'] = 'Development'
    log_path = root / '.codex_tmp' / 'cloud-api.log'
    log_path.parent.mkdir(exist_ok=True)
    api_log = log_path.open('w', encoding='utf-8')

    def start_api():
        process = subprocess.Popen([dotnet, str(root / 'src/backend/Htqlhdk.Api/bin/Release/net10.0/Htqlhdk.Api.dll'), '--urls', url],
                                   cwd=root, env=environment, stdout=api_log, stderr=subprocess.STDOUT,
                                   creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        for attempt in range(40):
            if process.poll() is not None:
                raise RuntimeError('API stopped; inspect local ignored cloud-api.log.')
            try:
                with urllib.request.urlopen(url + '/health/ready', timeout=2) as response:
                    if response.status == 200:
                        return process
            except OSError:
                pass
            time.sleep(0.25)
        process.terminate()
        process.wait(timeout=10)
        raise RuntimeError('API did not become ready.')

    api = start_api()
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    with client.open(url + '/api/v1/auth/csrf') as response:
        token = json.load(response)['token']
    payload = json.dumps({'username': 'admin', 'password': os.environ['HTQLHDK_BOOTSTRAP_ADMIN_PASSWORD']}).encode()
    with client.open(urllib.request.Request(url + '/api/v1/auth/login', data=payload,
                     headers={'Content-Type': 'application/json', 'X-CSRF-Token': token})) as response:
        assert response.status == 200
    with client.open(url + '/api/v1/context') as response:
        assert json.load(response)['isAdmin'] is True
    api.terminate()
    api.wait(timeout=10)
    api = start_api()
    with client.open(url + '/api/v1/context') as response:
        assert json.load(response)['isAdmin'] is True
    print('PASS: HTTP login, CSRF and session cookie after API restart using shared object storage.')
    api.terminate()
    api.wait(timeout=10)
    environment['ASPNETCORE_ENVIRONMENT'] = 'Production'
    environment['DOTNET_ENVIRONMENT'] = 'Production'
    environment['RENDER'] = 'true'
    # This phase tests HTTPS ingress only. The preceding phase covers S3;
    # production correctly rejects the loopback S3Mock HTTP endpoint.
    proxy_key = root / '.codex_tmp' / 'proxy-test.key'
    proxy_key.write_bytes(secrets.token_bytes(32))
    environment['HTQLHDK_STORAGE_PROVIDER'] = 'Local'
    environment['HTQLHDK_ENCRYPTION_KEY_FILE'] = str(proxy_key)
    environment['HTQLHDK_ARTIFACT_ROOT'] = str(root / '.codex_tmp' / 'proxy-artifacts')
    api = start_api()
    try:
        urllib.request.urlopen(url + '/api/v1/auth/csrf')
        raise AssertionError('Production antiforgery accepted plain HTTP.')
    except urllib.error.HTTPError as error:
        assert error.code == 422
    request = urllib.request.Request(url + '/api/v1/auth/csrf', headers={'X-Forwarded-Proto': 'https'})
    with urllib.request.urlopen(request) as response:
        assert json.load(response)['token']
        assert 'secure' in response.headers['Set-Cookie'].lower()
    print('PASS: Render HTTPS forwarding enables production CSRF with secure cookies; plain HTTP remains rejected.')
finally:
    if api is not None and api.poll() is None:
        api.terminate()
        api.wait(timeout=10)
    if api_log is not None:
        api_log.close()
    for name in containers:
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
