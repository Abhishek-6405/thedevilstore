"""Run the existing background jobs once from a trusted scheduler."""

import logging

from . import orders, stock_notifications
from .db import Session, settings


logger = logging.getLogger(__name__)


def reconcile_payments():
    with Session() as db:
        failures = orders.expire_orders(db, limit=12)
    if failures:
        logger.warning("Payment reconciliation deferred for %s order(s).", failures)


def deliver_restock_notifications():
    sent = stock_notifications.deliver_restock_batch()
    logger.info("Restock notifications accepted by relay: %s.", sent)


def main() -> int:
    jobs = {
        "Payment reconciliation": (settings.online_payments, reconcile_payments),
        "Restock notification delivery": (stock_notifications.smtp_enabled(), deliver_restock_notifications),
    }
    exit_code = 0
    for name, (enabled, run) in jobs.items():
        if not enabled:
            logger.info("%s skipped. Provider is disabled or unconfigured.", name)
            continue
        try:
            run()
        except Exception as error:
            logger.error("%s failed (%s).", name, type(error).__name__)
            exit_code = 1
    return exit_code


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    raise SystemExit(main())
