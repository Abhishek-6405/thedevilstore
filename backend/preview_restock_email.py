"""Print a fictional restock email using the application's message formatter."""

from types import SimpleNamespace
from unittest.mock import patch

from app import stock_notifications


def main():
    subscriber = SimpleNamespace(id=1, email="portfolio.customer@example.test", variant_id=1)
    product = SimpleNamespace(name="After Dark Oversized Tee", slug="after-dark-oversized-tee")

    with (
        patch.multiple(stock_notifications.settings, smtp_from="store@example.test", site_url="http://127.0.0.1:5173"),
        patch.object(stock_notifications, "deliver_message") as captured,
    ):
        stock_notifications.send_email(subscriber, product, "M", "Black")

    captured.assert_called_once()
    message = captured.call_args.args[0]
    print("DEMO email preview (delivery intercepted)")
    for header in ("From", "To", "Subject"):
        print(f"{header}: {message[header]}")
    print()
    print(message.get_content().rstrip())


if __name__ == "__main__":
    main()
