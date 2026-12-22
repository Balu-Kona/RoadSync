import json
import os
from pathlib import Path

import firebase_admin
from firebase_admin import auth, credentials


def verify_id_token(token: str) -> dict:
    if not firebase_admin._apps:
        service_account_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
        if service_account_json:
            credential = credentials.Certificate(json.loads(service_account_json))
        else:
            credential_path = Path(os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "/run/secrets/firebase-service-account.json"))
            credential = credentials.Certificate(credential_path)
        firebase_admin.initialize_app(credential)
    return auth.verify_id_token(token, clock_skew_seconds=5)
