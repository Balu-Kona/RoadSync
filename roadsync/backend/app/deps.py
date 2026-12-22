from uuid import UUID
from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import get_db
from app.firebase_auth import verify_id_token
from app.models import TripMember, User

def current_user_id(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> UUID:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing Firebase bearer token")
    try:
        claims = verify_id_token(authorization[7:])
    except Exception:
        raise HTTPException(401, "Invalid Firebase token")
    user = db.execute(select(User).where(User.firebase_uid == claims["uid"])).scalar_one_or_none()
    if not user:
        raise HTTPException(401, "Firebase account has not been initialized")
    return user.id

def require_member(db: Session, trip_id: UUID, user_id: UUID):
    membership = db.get(TripMember, (trip_id, user_id))
    if not membership:
        raise HTTPException(404, "Trip not found")
    return membership
