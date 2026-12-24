import io
import os
import secrets
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import cloudinary.uploader
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import admin
from app.auth import admin as require_admin
from app.db import db_session, settings
from app.main import app


@pytest.fixture
def upload_client(monkeypatch, tmp_path):
    database = Mock()
    monkeypatch.setattr(admin, 'uploads', tmp_path)
    monkeypatch.setitem(app.dependency_overrides, db_session, lambda: database)
    monkeypatch.setitem(app.dependency_overrides, require_admin, lambda: SimpleNamespace(id=1))
    with TestClient(app) as client:
        yield client, database


@pytest.fixture
def png_file():
    image = io.BytesIO()
    Image.new('RGB', (12, 12)).save(image, 'PNG')
    return {'file': ('image.png', image.getvalue(), 'image/png')}


def test_vercel_starts_without_cloudinary():
    result = subprocess.run(
        [sys.executable, '-B', '-c', '''
from fastapi.testclient import TestClient
from starlette.routing import Mount
from app.main import app, settings

assert settings.vercel and settings.production and not settings.cloudinary_url
assert not any(isinstance(route, Mount) and route.path == '/uploads' for route in app.routes)
with TestClient(app) as client:
    assert client.get('/api/version').status_code == 200
'''],
        env={**os.environ, 'VERCEL': '1', 'APP_ENV': 'production', 'CLOUDINARY_URL': '',
             'SITE_URL': 'https://store.example.com', 'CORS_ORIGINS': 'https://store.example.com',
             'JWT_SECRET': secrets.token_urlsafe(40), 'RAZORPAY_MODE': 'disabled',
             'DEV_ADMIN_PASSWORD': '', 'DEV_CUSTOMER_PASSWORD': '', 'SMTP_HOST': '', 'SMTP_FROM': '',
             'SMTP_USERNAME': '', 'SMTP_PASSWORD': ''},
        cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stderr


def test_vercel_upload_without_cloudinary_returns_service_unavailable(upload_client, monkeypatch, tmp_path):
    client, database = upload_client
    monkeypatch.setattr(settings, 'vercel', True)
    monkeypatch.setattr(settings, 'cloudinary_url', '')
    response = client.post('/api/admin/upload', files={'file': ('image.png', b'not decoded', 'image/png')})

    assert response.status_code == 503
    assert 'Image uploads are unavailable until Cloudinary is configured' in response.json()['detail']
    assert not list(tmp_path.iterdir())
    database.add.assert_not_called()
    database.commit.assert_not_called()


def test_vercel_upload_with_cloudinary_keeps_existing_upload_flow(upload_client, monkeypatch, tmp_path, png_file):
    client, database = upload_client
    monkeypatch.setattr(settings, 'vercel', True)
    monkeypatch.setattr(settings, 'cloudinary_url', 'cloudinary://test-cloud')
    configure = Mock()
    monkeypatch.setattr(cloudinary, 'config', configure)
    cloud_url = 'https://res.cloudinary.com/test-cloud/image/upload/devil-store/example.webp'

    def upload_webp(contents, *, folder, public_id, format, resource_type):
        assert (folder, format, resource_type) == ('devil-store', 'webp', 'image')
        assert public_id
        with Image.open(contents) as converted:
            assert converted.format == 'WEBP'
        return {'secure_url': cloud_url}

    monkeypatch.setattr(cloudinary.uploader, 'upload', upload_webp)
    response = client.post('/api/admin/upload', files=png_file)

    assert response.status_code == 200
    assert response.json() == {'url': cloud_url}
    assert not list(tmp_path.iterdir())
    configure.assert_called_once_with(cloud_name='test-cloud', api_key=None, api_secret=None, secure=True)
    database.commit.assert_called_once()


def test_non_vercel_upload_without_cloudinary_still_uses_local_storage(upload_client, monkeypatch, tmp_path, png_file):
    client, _ = upload_client
    monkeypatch.setattr(settings, 'vercel', False)
    monkeypatch.setattr(settings, 'cloudinary_url', '')
    response = client.post('/api/admin/upload', files=png_file)

    assert response.status_code == 200
    url = response.json()['url']
    assert url.startswith('/uploads/')
    with Image.open(tmp_path / url.rsplit('/', 1)[-1]) as saved:
        assert saved.format == 'WEBP'
