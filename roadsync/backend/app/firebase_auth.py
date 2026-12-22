import json
import os
from pathlib import Path

import firebase_admin
from firebase_admin import auth, credentials, storage


def get_firebase_app():
    if firebase_admin._apps:
        return firebase_admin.get_app()
    service_account_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
    if service_account_json:
        credential = credentials.Certificate(json.loads(service_account_json))
    else:
        credential_path = Path(os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "/run/secrets/firebase-service-account.json"))
        credential = credentials.Certificate(credential_path)
    storage_bucket = os.getenv("FIREBASE_STORAGE_BUCKET")
    options = {"storageBucket": storage_bucket} if storage_bucket else None
    return firebase_admin.initialize_app(credential, options)


def verify_id_token(token: str) -> dict:
    get_firebase_app()
    return auth.verify_id_token(token, clock_skew_seconds=5)


def get_storage_bucket():
    if not os.getenv("FIREBASE_STORAGE_BUCKET"):
        raise RuntimeError("FIREBASE_STORAGE_BUCKET is not configured")
    return storage.bucket(app=get_firebase_app())
