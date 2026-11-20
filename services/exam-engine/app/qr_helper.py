import base64
import hashlib
import hmac
import json
from typing import Any


QR_PREFIX = "MPMV1:"


def base64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def base64url_decode(s: str) -> bytes:
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode(s + pad)


def sign_qr_payload(payload: dict[str, Any], secret: str) -> str:
    body_json = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    body_b64 = base64url_encode(body_json.encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), body_b64.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    return f"{QR_PREFIX}{body_b64}.{sig}"


def verify_qr_payload(raw: str, secret: str | None = None) -> tuple[bool, dict[str, Any] | None, str | None]:
    if not raw.startswith(QR_PREFIX):
        return False, None, "invalid_prefix"
    rest = raw[len(QR_PREFIX):]
    if "." not in rest:
        return False, None, "malformed_token"
    body_b64, sig = rest.rsplit(".", 1)
    if secret:
        expected = hmac.new(secret.encode("utf-8"), body_b64.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
        if not hmac.compare_digest(sig, expected):
            return False, None, "invalid_signature"
    try:
        decoded = json.loads(base64url_decode(body_b64).decode("utf-8"))
        if not isinstance(decoded, dict):
            return False, None, "invalid_json"
        return True, decoded, None
    except Exception:
        return False, None, "invalid_payload"
