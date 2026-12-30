"""
Thin wrapper around the parts of the Paystack API this service needs.

The new platform has no wallet and no payouts, and payment initiation
and reconciliation live in services/api - so all that remains here is
inbound webhook signature verification (HMAC-SHA512 over the raw body).

Docs referenced: https://paystack.com/docs/payments/webhooks/
"""
from __future__ import annotations

import hashlib
import hmac

from app.config import Settings


class PaystackClient:
    """No HTTP client here on purpose: webhook verification is pure local
    hashing, so there is nothing to send to Paystack and nothing to close.
    (The old transfer/recipient methods went away with the wallet.)"""

    def __init__(self, settings: Settings):
        self._settings = settings

    def verify_webhook_signature(self, raw_body: bytes, signature_header: str) -> bool:
        """
        Paystack signs webhook payloads with HMAC-SHA512 using your
        secret key, sent in the x-paystack-signature header. This must
        be checked before trusting ANY webhook payload - otherwise
        anyone who finds the webhook URL can post fake events.
        """
        computed = hmac.new(
            self._settings.paystack_secret_key.encode("utf-8"),
            raw_body,
            hashlib.sha512,
        ).hexdigest()
        return hmac.compare_digest(computed, signature_header)
