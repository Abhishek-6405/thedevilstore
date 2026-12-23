import smtplib
import ssl
from email.message import EmailMessage

from .db import settings


def deliver_message(message: EmailMessage):
    context = ssl.create_default_context()
    smtp = None
    try:
        if settings.smtp_tls_mode == "implicit":
            smtp = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=10, context=context)
        else:
            smtp = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10)
            smtp.starttls(context=context)
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        refused = smtp.send_message(message)
        if refused:
            raise smtplib.SMTPRecipientsRefused(refused)
    finally:
        if smtp is not None:
            # DATA acceptance is the delivery result. A disconnected QUIT is not a reason to resend.
            try:
                smtp.close()
            except OSError:
                pass

