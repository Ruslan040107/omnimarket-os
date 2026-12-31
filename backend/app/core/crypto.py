import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


def _derive_fernet_key(secret: str) -> bytes:
    digest = hashlib.sha256(secret.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def _get_fernet(master_key: str | None = None) -> Fernet:
    key_source = master_key if master_key is not None else get_settings().master_key
    return Fernet(_derive_fernet_key(key_source))


def encrypt_secret(plaintext: str, master_key: str | None = None) -> str:
    if not plaintext:
        return ""
    token = _get_fernet(master_key).encrypt(plaintext.encode("utf-8"))
    return token.decode("ascii")


def decrypt_secret(ciphertext: str, master_key: str | None = None) -> str:
    if not ciphertext:
        return ""
    try:
        raw = _get_fernet(master_key).decrypt(ciphertext.encode("ascii"))
        return raw.decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Failed to decrypt secret with current master key") from exc
