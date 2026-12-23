import pytest

from app.main import guard, hits


@pytest.fixture(autouse=True)
def independent_rate_limit_window():
    with guard:
        hits.clear()
