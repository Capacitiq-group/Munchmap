"""
All transactional email - password resets, order confirmations, credit
notifications, restaurant onboarding/verification status, dispute
updates, everything - goes through Resend. No other email provider,
and no email sending logic anywhere else in the codebase.

This module is split the same way as the others: pure template/payload
building (testable without network) separate from the actual send call.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from html import escape
from typing import Any

import httpx

from app.config import Settings

RESEND_API_URL = "https://api.resend.com/emails"


class EmailTemplate(str, Enum):
    PASSWORD_RESET = "password_reset"
    CUSTOMER_ORDER_CONFIRMATION = "customer_order_confirmation"
    CUSTOMER_ORDER_READY = "customer_order_ready"
    RESTAURANT_NEW_ORDER = "restaurant_new_order"
    RESTAURANT_VERIFICATION_APPROVED = "restaurant_verification_approved"
    RESTAURANT_VERIFICATION_REJECTED = "restaurant_verification_rejected"
    RESTAURANT_SUBSCRIPTION_PAYMENT_FAILED = "restaurant_subscription_payment_failed"
    WELCOME_CREDIT_EARNED = "welcome_credit_earned"
    REFERRAL_CREDIT_EARNED = "referral_credit_earned"
    DISPUTE_OPENED = "dispute_opened"
    DISPUTE_RESOLVED = "dispute_resolved"


# From-address per sending context. Kept centralised so it's not decided
# ad hoc at each call site, and so it's obvious which inbox replies land in.
_FROM_ADDRESS = "Numo <notifications@numo.synkra.co.za>"
_SUPPORT_REPLY_TO = "support@numo.synkra.co.za"


@dataclass(frozen=True)
class EmailRequest:
    to: str
    subject: str
    html: str
    reply_to: str | None = None
    tags: dict[str, str] = field(default_factory=dict)


_NAVY, _ORANGE, _CREAM = "#0A1045", "#FF4000", "#F5F5F0"
_SUCCESS, _PENDING, _ERROR = "#137A4B", "#F5B700", "#C8102E"
_CDN = "https://res.cloudinary.com/dewvhnks3/image/upload"
_LOGO = f"{_CDN}/v1798801317/1000141650_hqmves.png"


def _layout(title: str, body: str, accent: str = _ORANGE) -> str:
    def logo(size: int) -> str:
        return (f'<a href="https://numo.co.za"><img src="{_LOGO}" alt="NUMO" width="{size}" '
                'style="vertical-align:middle;border:0;"></a>')

    return (
        f'<!doctype html><html><head><meta charset="utf-8"></head>'
        f'<body style="margin:0;padding:24px;background:{_CREAM};color:{_NAVY};font-family:Montserrat,Arial,sans-serif;">'
        f'<div style="max-width:520px;margin:0 auto;">'
        f'<div style="background:{_NAVY};padding:20px;text-align:center;">{logo(96)}</div>'
        f'<div style="height:6px;background:{accent};"></div>'
        f'<div style="padding:32px;"><h1 style="font-size:24px;margin:0 0 16px;">{escape(title)}</h1>{body}</div>'
        f'<div style="background:{_NAVY};color:{_CREAM};padding:20px;text-align:center;font-size:12px;">'
        f'Powered by {logo(40)}<br><a href="mailto:hello@numo.co.za" style="color:{_CREAM};">hello@numo.co.za</a>'
        f'</div></div></body></html>'
    )


def _button(url: str, label: str) -> str:
    return (f'<p><a href="{escape(url)}" style="display:inline-block;background:{_ORANGE};color:{_NAVY};'
            f'padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;">{label}</a></p>')


def build_password_reset_email(to: str, reset_url: str) -> EmailRequest:
    return EmailRequest(
        to=to,
        subject="Reset your Numo password",
        html=_layout("Reset your password", (
            f'<p>We received a request to reset your Numo password.</p>'
            f"{_button(reset_url, 'Reset your password')}"
            f'<p>If you did not request this, you can ignore this email.</p>'
        )),
        tags={"template": EmailTemplate.PASSWORD_RESET.value},
    )


def build_order_confirmation_email(
    to: str, restaurant_name: str, order_reference: str, order_summary_html: str, tracking_url: str
) -> EmailRequest:
    return EmailRequest(
        to=to,
        subject=f"Your order from {restaurant_name} is confirmed",
        html=_layout("Order confirmed", (
            f"<p>Your order reference is <strong>{escape(order_reference)}</strong>.</p>"
            f"{order_summary_html}"
            f"{_button(tracking_url, 'Track your order')}"
        ), _SUCCESS),
        reply_to=_SUPPORT_REPLY_TO,
        tags={"template": EmailTemplate.CUSTOMER_ORDER_CONFIRMATION.value},
    )


def build_welcome_credit_earned_email(to: str) -> EmailRequest:
    """Sent once when a new customer's sign-up credit is granted."""
    return EmailRequest(
        to=to,
        subject="Your R50 Numo Credits have landed",
        html=_layout("Your credits have landed", (
            "<p>Welcome to Numo!</p>"
            "<p>Your <strong>R50 Numo Credits</strong> have been added to your account "
            "and are ready to use on your next order from any participating restaurant.</p>"
        ), _SUCCESS),
        tags={"template": EmailTemplate.WELCOME_CREDIT_EARNED.value},
    )


def build_referral_credit_earned_email(to: str) -> EmailRequest:
    """Sent when a referred friend's first order earns the referrer a credit."""
    return EmailRequest(
        to=to,
        subject="You earned R25 Numo Credits",
        html=_layout("You earned credits", (
            "<p>Someone you referred just placed their first order - nice one!</p>"
            "<p><strong>R25 Numo Credits</strong> have been added to your account "
            "and are ready to use on your next order.</p>"
        ), _SUCCESS),
        tags={"template": EmailTemplate.REFERRAL_CREDIT_EARNED.value},
    )


def build_verification_approved_email(to: str, restaurant_name: str, listing_url: str) -> EmailRequest:
    return EmailRequest(
        to=to,
        subject="Your Numo listing is live",
        html=_layout("Your listing is live", (
            f"<p>Hi {escape(restaurant_name)},</p>"
            f"<p>Your documents have been verified and your listing is now live.</p>"
            f"{_button(listing_url, 'View your listing')}"
        ), _SUCCESS),
        tags={"template": EmailTemplate.RESTAURANT_VERIFICATION_APPROVED.value},
    )


def build_verification_rejected_email(to: str, restaurant_name: str, reason: str) -> EmailRequest:
    return EmailRequest(
        to=to,
        subject="We need something else from you before you go live",
        html=_layout("Action needed", (
            f"<p>Hi {escape(restaurant_name)},</p>"
            f"<p>We were not able to verify your listing yet: {escape(reason)}</p>"
            f"<p>Please update your documents in the portal and we will review again.</p>"
        ), _ERROR),
        reply_to=_SUPPORT_REPLY_TO,
        tags={"template": EmailTemplate.RESTAURANT_VERIFICATION_REJECTED.value},
    )


class EmailError(RuntimeError):
    def __init__(self, status_code: int, body: Any):
        self.status_code = status_code
        self.body = body
        super().__init__(f"Resend returned {status_code}: {body}")


class EmailService:
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None):
        self._settings = settings
        self._client = client or httpx.AsyncClient(timeout=15.0)

    async def send(self, request: EmailRequest) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "from": _FROM_ADDRESS,
            "to": [request.to],
            "subject": request.subject,
            "html": request.html,
        }
        if request.reply_to:
            payload["reply_to"] = request.reply_to
        if request.tags:
            payload["tags"] = [{"name": k, "value": v} for k, v in request.tags.items()]

        response = await self._client.post(
            RESEND_API_URL,
            headers={
                "Authorization": f"Bearer {self._settings.resend_api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
        )
        if response.status_code >= 400:
            raise EmailError(response.status_code, response.text)
        return response.json()

    async def close(self) -> None:
        await self._client.aclose()
