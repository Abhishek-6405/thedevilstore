from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

from app import worker


def test_unconfigured_worker_skips_external_calls(monkeypatch):
    monkeypatch.setattr(worker, "settings", SimpleNamespace(online_payments=False))
    monkeypatch.setattr(worker.stock_notifications, "smtp_enabled", lambda: False)
    deliver = Mock()
    session = Mock()
    monkeypatch.setattr(worker.stock_notifications, "deliver_restock_batch", deliver)
    monkeypatch.setattr(worker, "Session", session)

    assert worker.main() == 0
    deliver.assert_not_called()
    session.assert_not_called()


def test_worker_runs_both_jobs_and_reports_unexpected_failure(monkeypatch, caplog):
    monkeypatch.setattr(worker, "settings", SimpleNamespace(online_payments=True))
    monkeypatch.setattr(worker.stock_notifications, "smtp_enabled", lambda: True)
    db = object()
    monkeypatch.setattr(worker, "Session", lambda: nullcontext(db))
    reconcile = Mock(side_effect=RuntimeError("private details"))
    deliver = Mock(return_value=1)
    monkeypatch.setattr(worker.orders, "expire_orders", reconcile)
    monkeypatch.setattr(worker.stock_notifications, "deliver_restock_batch", deliver)

    assert worker.main() == 1
    reconcile.assert_called_once_with(db, limit=12)
    deliver.assert_called_once_with()
    assert "RuntimeError" in caplog.text
    assert "private details" not in caplog.text
