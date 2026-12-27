import secrets
import logging
import math
import base64
import binascii
from datetime import datetime, timedelta, timezone
from itertools import combinations
from urllib.parse import urlparse
from uuid import UUID
import httpx
from fastapi import FastAPI, Depends, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from app.database import get_db
from app.models import User, Trip, TripMember, Invitation, Vehicle, VehicleLocation, VehicleMember, TripMessage, DevicePushToken, TripAlbum, TripPhoto, TripPhotoReaction, TripCheckIn, TripMeetup, TripMeetupStatus, StopProposal, StopVote, TripPlan, PackingItem, TripPreference, TripPoll, TripPollOption, TripPollResponse, TripStatus
from app.schemas import DevUserCreate, UserOut, UserUpdate, PushTokenUpsert, TripPhotoUpload, TripAlbumCreate, TripPhotoReactionUpdate, TripCheckInCreate, TripMeetupCreate, TripMeetupStatusUpdate, TripCreate, TripOut, JoinTrip, VehicleCreate, VehicleOut, VehicleUpdate, VehicleLocationUpdate, VehicleLocationOut, InvitationOut, MessageCreate, StopProposalCreate, StopVoteCreate, TripPlanCreate, PackingItemCreate, PackingItemUpdate, TripPreferenceUpsert, PollCreate, PollResponseCreate
from app.deps import current_user_id, require_member
from app.config import settings
from app.firebase_auth import get_storage_bucket, verify_id_token

app = FastAPI(title="RoadSync API", version="0.1.0", description="RoadSync group travel coordination API")
logger = logging.getLogger(__name__)
ROUTES_ENDPOINT = "https://routes.googleapis.com/directions/v2:computeRoutes"
GIPHY_ENDPOINT = "https://api.giphy.com/v1/gifs"
ROUTE_CACHE_TTL = timedelta(seconds=60)
live_distance_cache: dict[str, tuple[datetime, list[dict]]] = {}
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in settings.cors_origins.split(",") if x.strip()] or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def google_duration_seconds(value: str | None) -> int:
    if not value:
        return 0
    try:
        return max(0, round(float(value.removesuffix("s"))))
    except ValueError:
        return 0

def miles(distance_meters: int | float) -> float:
    return round(float(distance_meters) / 1609.344, 1)

def route_summary(origin_lat: float, origin_lng: float, destination_lat: float, destination_lng: float, waypoint: tuple[float, float] | None = None) -> dict:
    if not settings.google_maps_api_key:
        raise HTTPException(503, "Driving route estimates are not configured")
    payload = {
        "origin": {"location": {"latLng": {"latitude": origin_lat, "longitude": origin_lng}}},
        "destination": {"location": {"latLng": {"latitude": destination_lat, "longitude": destination_lng}}},
        "travelMode": "DRIVE",
        "routingPreference": "TRAFFIC_AWARE",
    }
    if waypoint:
        waypoint_lat, waypoint_lng = waypoint
        payload["intermediates"] = [{"location": {"latLng": {"latitude": waypoint_lat, "longitude": waypoint_lng}}}]
    try:
        response = httpx.post(
            ROUTES_ENDPOINT,
            json=payload,
            headers={
                "X-Goog-Api-Key": settings.google_maps_api_key,
                "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.legs.distanceMeters,routes.legs.duration",
            },
            timeout=10,
        )
        response.raise_for_status()
        route = response.json().get("routes", [])[0]
    except (httpx.HTTPError, IndexError, KeyError):
        logger.exception("Google Routes calculation failed")
        raise HTTPException(502, "Could not calculate driving distance")
    legs = route.get("legs", [])
    first_leg = legs[0] if legs else route
    return {
        "distance_meters": route.get("distanceMeters", 0),
        "duration_seconds": google_duration_seconds(route.get("duration")),
        "first_leg_distance_meters": first_leg.get("distanceMeters", 0),
        "first_leg_duration_seconds": google_duration_seconds(first_leg.get("duration")),
    }

def enrich_places_with_routes(places: list[dict], origin_lat: float, origin_lng: float, trip: Trip) -> None:
    if not places or not settings.google_maps_api_key:
        return
    baseline = route_summary(origin_lat, origin_lng, trip.destination_lat, trip.destination_lng)
    for place in places[:5]:
        if place.get("latitude") is None or place.get("longitude") is None:
            continue
        via_stop = route_summary(
            origin_lat,
            origin_lng,
            trip.destination_lat,
            trip.destination_lng,
            (place["latitude"], place["longitude"]),
        )
        place["drive_miles"] = miles(via_stop["first_leg_distance_meters"])
        place["drive_minutes"] = max(1, round(via_stop["first_leg_duration_seconds"] / 60))
        place["detour_miles"] = max(0, round(miles(via_stop["distance_meters"] - baseline["distance_meters"]), 1))
        place["detour_minutes"] = max(0, round((via_stop["duration_seconds"] - baseline["duration_seconds"]) / 60))

@app.get("/health")
def health():
    return {"status": "ok", "service": "roadsync-api"}

@app.post("/v1/users/dev-bootstrap", response_model=UserOut)
def dev_bootstrap(payload: DevUserCreate, db: Session = Depends(get_db)):
    if settings.app_env != "development":
        raise HTTPException(404, "Not found")
    user = User(display_name=payload.display_name, email=payload.email)
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"user_id": user.id, "display_name": user.display_name, "email": user.email}

@app.post("/v1/users/firebase-bootstrap", response_model=UserOut)
def firebase_bootstrap(payload: DevUserCreate, authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing Firebase bearer token")
    try:
        claims = verify_id_token(authorization[7:])
    except Exception:
        logger.exception("Firebase token verification failed")
        raise HTTPException(401, "Invalid Firebase token")
    user = db.execute(select(User).where(User.firebase_uid == claims["uid"])).scalar_one_or_none()
    if not user:
        user = User(firebase_uid=claims["uid"], display_name=payload.display_name, email=claims.get("email"))
        db.add(user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            user = db.execute(select(User).where(User.firebase_uid == claims["uid"])).scalar_one_or_none()
            if not user:
                raise
        else:
            db.refresh(user)
    return {"user_id": user.id, "display_name": user.display_name, "email": user.email}

@app.patch("/v1/users/me", response_model=UserOut)
def update_current_user(payload: UserUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    display_name = payload.display_name.strip()
    if not display_name:
        raise HTTPException(422, "Display name cannot be blank")
    user.display_name = display_name
    db.commit()
    db.refresh(user)
    return {"user_id": user.id, "display_name": user.display_name, "email": user.email}

@app.put("/v1/users/me/push-token")
def upsert_push_token(payload: PushTokenUpsert, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    token = payload.token.strip()
    platform = payload.platform.strip().lower()
    if not token or platform not in ("ios", "android"):
        raise HTTPException(422, "A valid iOS or Android push token is required")
    device_token = db.execute(select(DevicePushToken).where(DevicePushToken.token == token)).scalar_one_or_none()
    if device_token:
        device_token.user_id = user_id
        device_token.platform = platform
    else:
        db.add(DevicePushToken(user_id=user_id, token=token, platform=platform))
    db.commit()
    return {"registered": True}

@app.post("/v1/trips", response_model=TripOut)
def create_trip(payload: TripCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    if not db.get(User, user_id):
        raise HTTPException(404, "User not found; bootstrap a development user first")
    if payload.route_mode not in ("shared", "flexible"):
        raise HTTPException(422, "route_mode must be shared or flexible")
    trip = Trip(
        name=payload.name,
        organizer_id=user_id,
        destination_name=payload.destination.name,
        destination_lat=payload.destination.latitude,
        destination_lng=payload.destination.longitude,
        departure_at=payload.departure_at,
        route_mode=payload.route_mode,
        status=TripStatus.planning,
    )
    db.add(trip)
    db.flush()
    db.add(TripMember(trip_id=trip.id, user_id=user_id, role="organizer"))
    db.commit()
    db.refresh(trip)
    return trip_out(trip)

def trip_out(trip):
    return {
        "trip_id": trip.id,
        "name": trip.name,
        "destination_name": trip.destination_name,
        "destination_lat": trip.destination_lat,
        "destination_lng": trip.destination_lng,
        "status": trip.status.value if hasattr(trip.status, "value") else trip.status,
        "route_mode": trip.route_mode,
    }

@app.get("/v1/trips")
def list_trips(user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Trip).join(TripMember, Trip.id == TripMember.trip_id).where(TripMember.user_id == user_id)
    ).scalars().all()
    return [trip_out(t) for t in rows]

@app.get("/v1/trips/{trip_id}")
def get_trip(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    trip = db.get(Trip, trip_id)
    vehicles = db.execute(select(Vehicle).where(Vehicle.trip_id == trip_id)).scalars().all()
    locations = {
        location.vehicle_id: location
        for location in db.execute(
            select(VehicleLocation).where(VehicleLocation.vehicle_id.in_([vehicle.id for vehicle in vehicles]))
        ).scalars()
    } if vehicles else {}
    members = db.execute(
        select(TripMember, User).join(User, User.id == TripMember.user_id).where(TripMember.trip_id == trip_id)
    ).all()
    return {
        **trip_out(trip),
        "members": [{"user_id": str(m.user_id), "display_name": user.display_name, "role": m.role} for m, user in members],
        "vehicles": [{
            "vehicle_id": str(v.id), "name": v.name,
            "status": v.status, "sharing_user_id": str(v.sharing_user_id) if v.sharing_user_id else None,
            "location": location_out(locations.get(v.id))
        } for v in vehicles]
    }

def location_out(location):
    if not location:
        return None
    return {
        "latitude": location.latitude,
        "longitude": location.longitude,
        "accuracy_m": location.accuracy_m,
        "captured_at": location.captured_at,
    }

@app.get("/v1/trips/{trip_id}/coordination")
def get_trip_coordination(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    check_ins = db.execute(
        select(TripCheckIn, User).join(User, User.id == TripCheckIn.user_id)
        .where(TripCheckIn.trip_id == trip_id).order_by(TripCheckIn.created_at.desc()).limit(20)
    ).all()
    meetup = db.execute(select(TripMeetup).where(TripMeetup.trip_id == trip_id)).scalar_one_or_none()
    meetup_out = None
    if meetup:
        statuses = db.execute(
            select(TripMeetupStatus, User).join(User, User.id == TripMeetupStatus.user_id)
            .where(TripMeetupStatus.meetup_id == meetup.id)
        ).all()
        meetup_out = {
            "meetup_id": str(meetup.id), "name": meetup.name, "latitude": meetup.latitude, "longitude": meetup.longitude,
            "can_update": meetup.creator_id == user_id,
            "my_status": next((status.status for status, _ in statuses if status.user_id == user_id), None),
            "statuses": [{"display_name": user.display_name, "status": status.status} for status, user in statuses],
        }
    return {
        "check_ins": [{"check_in_id": str(check_in.id), "kind": check_in.kind, "display_name": user.display_name, "created_at": check_in.created_at} for check_in, user in check_ins],
        "meetup": meetup_out,
    }

@app.post("/v1/trips/{trip_id}/check-ins")
def create_trip_check_in(trip_id: UUID, payload: TripCheckInCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    check_in = TripCheckIn(trip_id=trip_id, user_id=user_id, kind=payload.kind)
    db.add(check_in)
    db.commit()
    return {"check_in_id": str(check_in.id), "kind": check_in.kind}

@app.put("/v1/trips/{trip_id}/meetup")
def set_trip_meetup(trip_id: UUID, payload: TripMeetupCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    membership = require_member(db, trip_id, user_id)
    if membership.role not in ("organizer", "admin"):
        raise HTTPException(403, "Only organizers and admins can set a meet-up point")
    meetup = db.execute(select(TripMeetup).where(TripMeetup.trip_id == trip_id)).scalar_one_or_none()
    if meetup:
        meetup.name = payload.name.strip()
        meetup.latitude = payload.latitude
        meetup.longitude = payload.longitude
        meetup.creator_id = user_id
        db.execute(delete(TripMeetupStatus).where(TripMeetupStatus.meetup_id == meetup.id))
    else:
        meetup = TripMeetup(trip_id=trip_id, creator_id=user_id, name=payload.name.strip(), latitude=payload.latitude, longitude=payload.longitude)
        db.add(meetup)
    db.commit()
    return {"meetup_id": str(meetup.id), "name": meetup.name}

@app.put("/v1/meetups/{meetup_id}/status")
def set_meetup_status(meetup_id: UUID, payload: TripMeetupStatusUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    meetup = db.get(TripMeetup, meetup_id)
    if not meetup:
        raise HTTPException(404, "Meet-up point not found")
    require_member(db, meetup.trip_id, user_id)
    status = db.get(TripMeetupStatus, (meetup_id, user_id))
    if status:
        status.status = payload.status
    else:
        db.add(TripMeetupStatus(meetup_id=meetup_id, user_id=user_id, status=payload.status))
    db.commit()
    return {"meetup_id": str(meetup_id), "status": payload.status}

@app.get("/v1/trips/{trip_id}/live-distances")
def get_live_distances(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    cached = live_distance_cache.get(str(trip_id))
    now = datetime.now(timezone.utc)
    if cached and now - cached[0] < ROUTE_CACHE_TTL:
        return {"pairs": cached[1], "cached": True}

    vehicle_locations = db.execute(
        select(Vehicle, VehicleLocation)
        .join(VehicleLocation, VehicleLocation.vehicle_id == Vehicle.id)
        .where(Vehicle.trip_id == trip_id)
    ).all()
    if len(vehicle_locations) < 2:
        return {"pairs": [], "message": "Waiting for at least two vehicles to share a location."}

    pairs = []
    for (first_vehicle, first_location), (second_vehicle, second_location) in combinations(vehicle_locations[:6], 2):
        route = route_summary(
            first_location.latitude,
            first_location.longitude,
            second_location.latitude,
            second_location.longitude,
        )
        pairs.append({
            "from_vehicle_id": str(first_vehicle.id),
            "from_vehicle_name": first_vehicle.name,
            "to_vehicle_id": str(second_vehicle.id),
            "to_vehicle_name": second_vehicle.name,
            "distance_miles": miles(route["distance_meters"]),
            "duration_minutes": max(1, round(route["duration_seconds"] / 60)),
        })
    live_distance_cache[str(trip_id)] = (now, pairs)
    return {"pairs": pairs, "cached": False}

@app.get("/v1/trips/{trip_id}/messages")
def list_messages(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    return [message_out(message, user, user_id) for message, user in db.execute(select(TripMessage, User).join(User, User.id == TripMessage.user_id).where(TripMessage.trip_id == trip_id).order_by(TripMessage.created_at)).all()]

@app.get("/v1/trips/{trip_id}/chat-media")
def list_chat_media(trip_id: UUID, kind: str = "gif", q: str = "", user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    if kind not in ("gif", "meme"):
        raise HTTPException(422, "Unsupported chat media type")
    if not settings.giphy_api_key:
        raise HTTPException(503, "GIF search is not configured")
    query = q.strip()
    endpoint = f"{GIPHY_ENDPOINT}/search" if query or kind == "meme" else f"{GIPHY_ENDPOINT}/trending"
    params = {"api_key": settings.giphy_api_key, "limit": 24, "rating": "g"}
    if endpoint.endswith("/search"):
        params["q"] = query or "memes"
    try:
        response = httpx.get(endpoint, params=params, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError:
        logger.exception("GIPHY search failed")
        raise HTTPException(502, "Could not load GIFs right now")
    items = []
    for media in response.json().get("data", []):
        images = media.get("images", {})
        preview_url = images.get("fixed_width_small", {}).get("url") or images.get("downsized_small", {}).get("url")
        media_url = images.get("original", {}).get("url") or preview_url
        if preview_url and media_url:
            items.append({"id": media.get("id"), "title": media.get("title") or "GIF", "preview_url": preview_url, "media_url": media_url})
    return {"items": items}

def send_trip_push_notifications(db: Session, trip_id: UUID, sender_id: UUID, title: str, body: str, data: dict[str, str]):
    tokens = db.execute(
        select(DevicePushToken.token)
        .join(TripMember, TripMember.user_id == DevicePushToken.user_id)
        .where(TripMember.trip_id == trip_id, DevicePushToken.user_id != sender_id)
    ).scalars().all()
    messages = [{
        "to": token,
        "sound": "default",
        "title": title,
        "body": body[:180],
        "data": data,
    } for token in set(tokens)]
    if not messages:
        return
    try:
        response = httpx.post("https://exp.host/--/api/v2/push/send", json=messages, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError:
        logger.exception("Expo push notification delivery failed")

@app.post("/v1/trips/{trip_id}/messages")
def create_message(trip_id: UUID, payload: MessageCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    body = payload.body.strip()
    attachment_path = None
    attachment_external_url = None
    content_type = None
    if payload.attachment_data_base64 and payload.giphy_media_url:
        raise HTTPException(422, "Choose one chat attachment")
    if payload.attachment_data_base64:
        content_type = (payload.attachment_content_type or "").lower().strip()
        if content_type not in ("image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"):
            raise HTTPException(422, "Please choose an image or GIF")
        try:
            attachment_data = base64.b64decode(payload.attachment_data_base64, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(422, "Attachment data is invalid")
        if len(attachment_data) > 10 * 1024 * 1024:
            raise HTTPException(413, "GIFs and memes must be 10 MB or smaller")
        extension = ".jpg"
        if payload.attachment_filename and "." in payload.attachment_filename:
            candidate = "." + payload.attachment_filename.rsplit(".", 1)[1].lower()
            if candidate in (".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic"):
                extension = candidate
        attachment_path = f"trip-chat/{trip_id}/{secrets.token_urlsafe(18)}{extension}"
        try:
            get_storage_bucket().blob(attachment_path).upload_from_string(attachment_data, content_type=content_type)
        except RuntimeError as error:
            raise HTTPException(503, str(error))
        except Exception:
            logger.exception("Chat attachment upload failed")
            raise HTTPException(502, "Could not upload GIF or meme")
    if payload.giphy_media_url:
        parsed_url = urlparse(payload.giphy_media_url)
        hostname = parsed_url.hostname or ""
        if parsed_url.scheme != "https" or not (hostname == "giphy.com" or hostname.endswith(".giphy.com")):
            raise HTTPException(422, "GIF must come from the VamoMates GIF library")
        attachment_external_url = payload.giphy_media_url
        content_type = "image/gif"
    if not body and not attachment_path and not attachment_external_url:
        raise HTTPException(422, "Write a message or choose a GIF or meme")
    message = TripMessage(
        trip_id=trip_id,
        user_id=user_id,
        body=body,
        attachment_path=attachment_path,
        attachment_external_url=attachment_external_url,
        attachment_content_type=content_type,
    )
    db.add(message); db.commit()
    sender = db.get(User, user_id)
    send_trip_push_notifications(
        db, trip_id, user_id, f"{sender.display_name} in RoadSync", message.body or "Sent a GIF or meme",
        {"trip_id": str(trip_id), "screen": "chat"},
    )
    return message_out(message, sender, user_id)

@app.delete("/v1/messages/{message_id}")
def delete_message(message_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    message = db.get(TripMessage, message_id)
    if not message:
        raise HTTPException(404, "Message not found")
    require_member(db, message.trip_id, user_id)
    if message.user_id != user_id:
        raise HTTPException(403, "Only the person who sent this message can delete it")
    if message.attachment_path:
        try:
            get_storage_bucket().blob(message.attachment_path).delete()
        except Exception:
            logger.exception("Could not delete chat attachment from storage")
    db.delete(message)
    db.commit()
    return {"deleted": True}

def signed_storage_url(storage_path: str):
    try:
        return get_storage_bucket().blob(storage_path).generate_signed_url(
            version="v4", expiration=timedelta(hours=1), method="GET"
        )
    except Exception:
        logger.exception("Could not create a signed storage URL")
        return None

def message_out(message: TripMessage, sender: User, user_id: UUID):
    return {
        "message_id": str(message.id),
        "user_id": str(message.user_id),
        "body": message.body,
        "display_name": sender.display_name,
        "created_at": message.created_at,
        "can_delete": message.user_id == user_id,
        "attachment_url": message.attachment_external_url or (signed_storage_url(message.attachment_path) if message.attachment_path else None),
        "attachment_content_type": message.attachment_content_type,
    }

def signed_photo_url(photo: TripPhoto):
    return signed_storage_url(photo.storage_path)

def photo_out(photo: TripPhoto, uploader: User, user_id: UUID, reactions: list[TripPhotoReaction]):
    reaction_counts = {emoji: sum(reaction.emoji == emoji for reaction in reactions) for emoji in ("love", "laugh", "like")}
    return {
        "photo_id": str(photo.id),
        "caption": photo.caption,
        "content_type": photo.content_type,
        "display_name": uploader.display_name,
        "created_at": photo.created_at,
        "album_id": str(photo.album_id) if photo.album_id else None,
        "can_delete": photo.uploader_id == user_id,
        "url": signed_photo_url(photo),
        "reactions": [{"emoji": emoji, "count": count} for emoji, count in reaction_counts.items() if count],
        "my_reaction": next((reaction.emoji for reaction in reactions if reaction.user_id == user_id), None),
    }

@app.get("/v1/trips/{trip_id}/albums")
def list_trip_albums(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    rows = db.execute(
        select(TripAlbum, User)
        .join(User, User.id == TripAlbum.creator_id)
        .where(TripAlbum.trip_id == trip_id)
        .order_by(TripAlbum.created_at)
    ).all()
    albums = []
    for album, creator in rows:
        photos = db.execute(
            select(TripPhoto).where(TripPhoto.album_id == album.id).order_by(TripPhoto.created_at.desc())
        ).scalars().all()
        albums.append({
            "album_id": str(album.id), "name": album.name, "display_name": creator.display_name,
            "can_delete": album.creator_id == user_id, "photo_count": len(photos),
            "cover_url": signed_photo_url(photos[0]) if photos else None,
        })
    return albums

@app.post("/v1/trips/{trip_id}/albums")
def create_trip_album(trip_id: UUID, payload: TripAlbumCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    name = payload.name.strip()
    album = TripAlbum(trip_id=trip_id, creator_id=user_id, name=name)
    db.add(album)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An album with that name already exists")
    return {"album_id": str(album.id), "name": album.name}

@app.delete("/v1/albums/{album_id}")
def delete_trip_album(album_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    album = db.get(TripAlbum, album_id)
    if not album:
        raise HTTPException(404, "Album not found")
    require_member(db, album.trip_id, user_id)
    if album.creator_id != user_id:
        raise HTTPException(403, "Only the person who created this album can delete it")
    for photo in db.execute(select(TripPhoto).where(TripPhoto.album_id == album_id)).scalars():
        photo.album_id = None
    db.delete(album)
    db.commit()
    return {"deleted": True}

@app.get("/v1/trips/{trip_id}/photos")
def list_trip_photos(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    rows = db.execute(
        select(TripPhoto, User)
        .join(User, User.id == TripPhoto.uploader_id)
        .where(TripPhoto.trip_id == trip_id)
        .order_by(TripPhoto.created_at.desc())
    ).all()
    return [photo_out(
        photo, uploader, user_id,
        db.execute(select(TripPhotoReaction).where(TripPhotoReaction.photo_id == photo.id)).scalars().all(),
    ) for photo, uploader in rows]

@app.post("/v1/trips/{trip_id}/photos")
def upload_trip_photo(
    trip_id: UUID,
    payload: TripPhotoUpload,
    user_id: UUID = Depends(current_user_id),
    db: Session = Depends(get_db),
):
    require_member(db, trip_id, user_id)
    if payload.album_id:
        album = db.get(TripAlbum, payload.album_id)
        if not album or album.trip_id != trip_id:
            raise HTTPException(422, "Album does not belong to this trip")
    content_type = payload.content_type.lower().strip()
    if content_type not in ("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"):
        raise HTTPException(422, "Please choose an image file")
    try:
        image_data = base64.b64decode(payload.data_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "Photo data is invalid")
    if len(image_data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Photos must be 10 MB or smaller")
    extension = ".jpg"
    if payload.filename and "." in payload.filename:
        candidate = "." + payload.filename.rsplit(".", 1)[1].lower()
        if candidate in (".jpg", ".jpeg", ".png", ".heic", ".webp"):
            extension = candidate
    storage_path = f"trip-photos/{trip_id}/{secrets.token_urlsafe(18)}{extension}"
    try:
        get_storage_bucket().blob(storage_path).upload_from_string(image_data, content_type=content_type)
    except RuntimeError as error:
        raise HTTPException(503, str(error))
    except Exception:
        logger.exception("Trip photo upload failed")
        raise HTTPException(502, "Could not upload photo")
    trip_photo = TripPhoto(
        trip_id=trip_id,
        album_id=payload.album_id,
        uploader_id=user_id,
        storage_path=storage_path,
        caption=payload.caption.strip() if payload.caption and payload.caption.strip() else None,
        content_type=content_type,
    )
    db.add(trip_photo)
    db.commit()
    db.refresh(trip_photo)
    return photo_out(trip_photo, db.get(User, user_id), user_id, [])

@app.put("/v1/photos/{photo_id}/reaction")
def react_to_trip_photo(photo_id: UUID, payload: TripPhotoReactionUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    photo = db.get(TripPhoto, photo_id)
    if not photo:
        raise HTTPException(404, "Photo not found")
    require_member(db, photo.trip_id, user_id)
    reaction = db.get(TripPhotoReaction, (photo_id, user_id))
    if reaction:
        reaction.emoji = payload.emoji
    else:
        db.add(TripPhotoReaction(photo_id=photo_id, user_id=user_id, emoji=payload.emoji))
    db.commit()
    return {"photo_id": str(photo_id), "emoji": payload.emoji}

@app.delete("/v1/photos/{photo_id}/reaction")
def remove_trip_photo_reaction(photo_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    photo = db.get(TripPhoto, photo_id)
    if not photo:
        raise HTTPException(404, "Photo not found")
    require_member(db, photo.trip_id, user_id)
    reaction = db.get(TripPhotoReaction, (photo_id, user_id))
    if reaction:
        db.delete(reaction)
        db.commit()
    return {"deleted": True}

@app.delete("/v1/photos/{photo_id}")
def delete_trip_photo(photo_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    photo = db.get(TripPhoto, photo_id)
    if not photo:
        raise HTTPException(404, "Photo not found")
    require_member(db, photo.trip_id, user_id)
    if photo.uploader_id != user_id:
        raise HTTPException(403, "Only the person who uploaded this photo can delete it")
    try:
        get_storage_bucket().blob(photo.storage_path).delete()
    except Exception:
        logger.exception("Could not delete trip photo from storage")
    db.execute(delete(TripPhotoReaction).where(TripPhotoReaction.photo_id == photo_id))
    db.delete(photo)
    db.commit()
    return {"deleted": True}

def stop_proposal_out(proposal, proposer, votes, user_id):
    return {
        "proposal_id": str(proposal.id),
        "title": proposal.title,
        "category": proposal.category,
        "status": proposal.status,
        "display_name": proposer.display_name,
        "created_at": proposal.created_at,
        "yes_count": sum(vote.vote == "yes" for vote in votes),
        "no_count": sum(vote.vote == "no" for vote in votes),
        "my_vote": next((vote.vote for vote in votes if vote.user_id == user_id), None),
        "can_delete": proposal.proposer_id == user_id,
    }

@app.get("/v1/trips/{trip_id}/stop-proposals")
def list_stop_proposals(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    rows = db.execute(
        select(StopProposal, User)
        .join(User, User.id == StopProposal.proposer_id)
        .where(StopProposal.trip_id == trip_id)
        .order_by(StopProposal.created_at.desc())
    ).all()
    proposals = []
    for proposal, proposer in rows:
        votes = db.execute(select(StopVote).where(StopVote.proposal_id == proposal.id)).scalars().all()
        proposals.append(stop_proposal_out(proposal, proposer, votes, user_id))
    return proposals

@app.post("/v1/trips/{trip_id}/stop-proposals")
def create_stop_proposal(trip_id: UUID, payload: StopProposalCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    proposal = StopProposal(
        trip_id=trip_id,
        proposer_id=user_id,
        title=payload.title,
        category=payload.category,
    )
    db.add(proposal)
    db.commit()
    return {"proposal_id": str(proposal.id), "title": proposal.title}

@app.delete("/v1/stop-proposals/{proposal_id}")
def delete_stop_proposal(proposal_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    proposal = db.get(StopProposal, proposal_id)
    if not proposal:
        raise HTTPException(404, "Stop proposal not found")
    require_member(db, proposal.trip_id, user_id)
    if proposal.proposer_id != user_id:
        raise HTTPException(403, "Only the person who created this stop can delete it")
    db.execute(delete(StopVote).where(StopVote.proposal_id == proposal_id))
    db.delete(proposal)
    db.commit()
    return {"deleted": True}

@app.post("/v1/stop-proposals/{proposal_id}/vote")
def vote_on_stop_proposal(proposal_id: UUID, payload: StopVoteCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    proposal = db.get(StopProposal, proposal_id)
    if not proposal:
        raise HTTPException(404, "Stop proposal not found")
    require_member(db, proposal.trip_id, user_id)
    vote = db.get(StopVote, (proposal_id, user_id))
    if vote:
        vote.vote = payload.vote
    else:
        db.add(StopVote(proposal_id=proposal_id, user_id=user_id, vote=payload.vote))
    db.commit()
    return {"proposal_id": str(proposal_id), "vote": payload.vote}

def poll_out(poll, creator, options, responses, user_id):
    return {
        "poll_id": str(poll.id),
        "question": poll.question,
        "category": poll.category,
        "display_name": creator.display_name,
        "my_option_id": next((str(response.option_id) for response in responses if response.user_id == user_id), None),
        "can_delete": poll.creator_id == user_id,
        "options": [{
            "option_id": str(option.id),
            "label": option.label,
            "vote_count": sum(response.option_id == option.id for response in responses),
        } for option in options],
    }

@app.get("/v1/trips/{trip_id}/polls")
def list_trip_polls(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    rows = db.execute(
        select(TripPoll, User).join(User, User.id == TripPoll.creator_id)
        .where(TripPoll.trip_id == trip_id).order_by(TripPoll.created_at.desc())
    ).all()
    polls = []
    for poll, creator in rows:
        options = db.execute(select(TripPollOption).where(TripPollOption.poll_id == poll.id).order_by(TripPollOption.position)).scalars().all()
        responses = db.execute(select(TripPollResponse).where(TripPollResponse.poll_id == poll.id)).scalars().all()
        polls.append(poll_out(poll, creator, options, responses, user_id))
    return polls

@app.post("/v1/trips/{trip_id}/polls")
def create_trip_poll(trip_id: UUID, payload: PollCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    question = payload.question.strip()
    options = [option.strip() for option in payload.options if option.strip()]
    if not question or len(options) < 2 or any(len(option) > 100 for option in options) or len(set(option.casefold() for option in options)) != len(options):
        raise HTTPException(422, "Provide at least two different poll options")
    poll = TripPoll(trip_id=trip_id, creator_id=user_id, question=question, category=payload.category)
    db.add(poll)
    db.flush()
    for position, option in enumerate(options):
        db.add(TripPollOption(poll_id=poll.id, label=option, position=position))
    db.commit()
    return {"poll_id": str(poll.id), "question": poll.question}

@app.delete("/v1/polls/{poll_id}")
def delete_trip_poll(poll_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    poll = db.get(TripPoll, poll_id)
    if not poll:
        raise HTTPException(404, "Poll not found")
    require_member(db, poll.trip_id, user_id)
    if poll.creator_id != user_id:
        raise HTTPException(403, "Only the person who created this poll can delete it")
    db.execute(delete(TripPollResponse).where(TripPollResponse.poll_id == poll_id))
    db.execute(delete(TripPollOption).where(TripPollOption.poll_id == poll_id))
    db.delete(poll)
    db.commit()
    return {"deleted": True}

@app.put("/v1/polls/{poll_id}/response")
def respond_to_poll(poll_id: UUID, payload: PollResponseCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    poll = db.get(TripPoll, poll_id)
    if not poll:
        raise HTTPException(404, "Poll not found")
    require_member(db, poll.trip_id, user_id)
    option = db.get(TripPollOption, payload.option_id)
    if not option or option.poll_id != poll_id:
        raise HTTPException(422, "Option does not belong to this poll")
    response = db.get(TripPollResponse, (poll_id, user_id))
    if response:
        response.option_id = option.id
    else:
        db.add(TripPollResponse(poll_id=poll_id, user_id=user_id, option_id=option.id))
    db.commit()
    return {"poll_id": str(poll_id), "option_id": str(option.id)}

@app.get("/v1/trips/{trip_id}/plans")
def list_trip_plans(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    return [{
        "plan_id": str(plan.id), "title": plan.title, "details": plan.details,
        "display_name": creator.display_name, "created_at": plan.created_at, "can_delete": plan.creator_id == user_id,
    } for plan, creator in db.execute(
        select(TripPlan, User).join(User, User.id == TripPlan.creator_id)
        .where(TripPlan.trip_id == trip_id).order_by(TripPlan.created_at)
    ).all()]

@app.post("/v1/trips/{trip_id}/plans")
def create_trip_plan(trip_id: UUID, payload: TripPlanCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    plan = TripPlan(trip_id=trip_id, creator_id=user_id, title=payload.title, details=payload.details)
    db.add(plan)
    db.commit()
    return {"plan_id": str(plan.id), "title": plan.title}

@app.delete("/v1/plans/{plan_id}")
def delete_trip_plan(plan_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    plan = db.get(TripPlan, plan_id)
    if not plan:
        raise HTTPException(404, "Plan not found")
    require_member(db, plan.trip_id, user_id)
    if plan.creator_id != user_id:
        raise HTTPException(403, "Only the person who added this plan can delete it")
    db.delete(plan)
    db.commit()
    return {"deleted": True}

@app.get("/v1/trips/{trip_id}/packing-items")
def list_packing_items(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    items = db.execute(select(PackingItem).where(PackingItem.trip_id == trip_id).order_by(PackingItem.is_packed, PackingItem.created_at)).scalars().all()
    users = {member.user_id: user.display_name for member, user in db.execute(select(TripMember, User).join(User, User.id == TripMember.user_id).where(TripMember.trip_id == trip_id)).all()}
    return [{
        "packing_item_id": str(item.id), "title": item.title, "quantity": item.quantity,
        "is_packed": item.is_packed,
        "assigned_user_id": str(item.assigned_user_id) if item.assigned_user_id else None,
        "assigned_to": users.get(item.assigned_user_id),
        "can_delete": item.creator_id == user_id,
    } for item in items]

@app.post("/v1/trips/{trip_id}/packing-items")
def create_packing_item(trip_id: UUID, payload: PackingItemCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    if payload.assigned_user_id and not db.get(TripMember, (trip_id, payload.assigned_user_id)):
        raise HTTPException(422, "Assigned user must belong to the trip")
    titles = [title.strip() for title in payload.title.split(",") if title.strip()]
    if not titles:
        raise HTTPException(422, "Enter at least one packing item")
    items = [
        PackingItem(
            trip_id=trip_id,
            creator_id=user_id,
            title=title,
            quantity=payload.quantity,
            assigned_user_id=payload.assigned_user_id,
        )
        for title in titles
    ]
    for item in items:
        db.add(item)
    db.commit()
    return {"packing_items": [{"packing_item_id": str(item.id), "title": item.title} for item in items]}

@app.patch("/v1/packing-items/{packing_item_id}")
def update_packing_item(packing_item_id: UUID, payload: PackingItemUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    item = db.get(PackingItem, packing_item_id)
    if not item:
        raise HTTPException(404, "Packing item not found")
    require_member(db, item.trip_id, user_id)
    item.is_packed = payload.is_packed
    db.commit()
    return {"packing_item_id": str(item.id), "is_packed": item.is_packed}

@app.delete("/v1/packing-items/{packing_item_id}")
def delete_packing_item(packing_item_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    item = db.get(PackingItem, packing_item_id)
    if not item:
        raise HTTPException(404, "Packing item not found")
    require_member(db, item.trip_id, user_id)
    if item.creator_id != user_id:
        raise HTTPException(403, "Only the person who added this item can delete it")
    db.delete(item)
    db.commit()
    return {"deleted": True}

def preference_out(preference, user):
    return {
        "user_id": str(preference.user_id),
        "display_name": user.display_name,
        "travel_group": preference.travel_group,
        "pace": preference.pace,
        "interests": preference.interests,
        "food_preferences": preference.food_preferences,
        "budget": preference.budget,
    }

@app.get("/v1/trips/{trip_id}/preferences")
def list_trip_preferences(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    return [preference_out(preference, user) for preference, user in db.execute(
        select(TripPreference, User).join(User, User.id == TripPreference.user_id)
        .where(TripPreference.trip_id == trip_id)
    ).all()]

@app.put("/v1/trips/{trip_id}/preferences")
def upsert_trip_preference(trip_id: UUID, payload: TripPreferenceUpsert, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    preference = db.get(TripPreference, (trip_id, user_id))
    values = payload.model_dump()
    if preference:
        for key, value in values.items():
            setattr(preference, key, value)
    else:
        preference = TripPreference(trip_id=trip_id, user_id=user_id, **values)
        db.add(preference)
    db.commit()
    user = db.get(User, user_id)
    return preference_out(preference, user)

def place_types_for(preferences, category):
    if category == "food":
        return ["restaurant", "cafe", "bakery"]
    interests = {interest.lower() for preference in preferences for interest in preference.interests}
    types = []
    if "nature" in interests:
        types.append("park")
    if "history" in interests:
        types.append("museum")
    if "shopping" in interests:
        types.append("shopping_mall")
    if "adventure" in interests:
        types.append("amusement_park")
    if "nightlife" in interests:
        types.append("night_club")
    return types or ["tourist_attraction", "park", "museum"]

@app.get("/v1/trips/{trip_id}/suggestions")
def get_trip_suggestions(trip_id: UUID, proposal_id: UUID | None = None, category: str | None = None, query: str | None = None, filters: str | None = None, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    require_member(db, trip_id, user_id)
    member_count = db.execute(select(TripMember.user_id).where(TripMember.trip_id == trip_id)).scalars().all()
    preferences = db.execute(select(TripPreference).where(TripPreference.trip_id == trip_id)).scalars().all()
    proposal = None
    if proposal_id:
        proposal = db.get(StopProposal, proposal_id)
        if not proposal or proposal.trip_id != trip_id:
            raise HTTPException(404, "Stop proposal not found")
        votes = db.execute(select(StopVote).where(StopVote.proposal_id == proposal_id)).scalars().all()
        yes_votes = sum(vote.vote == "yes" for vote in votes)
        all_voted = len(votes) >= len(member_count)
        required_yes = math.ceil(len(member_count) * 0.6)
        if not all_voted and yes_votes < required_yes:
            return {
                "ready": False,
                "reason": "Waiting for group consensus",
                "yes_votes": yes_votes,
                "required_yes": required_yes,
                "votes_received": len(votes),
                "member_count": len(member_count),
                "places": [],
            }
    if not settings.google_maps_api_key:
        raise HTTPException(503, "Place suggestions are not configured")
    trip = db.get(Trip, trip_id)
    locations = db.execute(
        select(VehicleLocation).join(Vehicle, Vehicle.id == VehicleLocation.vehicle_id).where(Vehicle.trip_id == trip_id)
    ).scalars().all()
    latitude = sum(location.latitude for location in locations) / len(locations) if locations else trip.destination_lat
    longitude = sum(location.longitude for location in locations) / len(locations) if locations else trip.destination_lng
    category = proposal.category if proposal else category or "activity"
    if category not in ("activity", "food", "break", "sight", "places", "cuisine"):
        raise HTTPException(422, "Unsupported suggestion category")
    if category in ("cuisine", "places"):
        category = "food" if category == "cuisine" else "activity"
    selected_filters = {item.strip().lower() for item in (filters or "").split(",") if item.strip()}
    food_preferences = [preference.food_preferences for preference in preferences if preference.food_preferences]
    if query or selected_filters:
        endpoint = "https://places.googleapis.com/v1/places:searchText"
        filter_terms = {
            "food": "restaurants",
            "activities": "things to do",
            "kids": "family friendly",
            "nature": "parks nature",
            "shopping": "shopping",
            "quick stop": "coffee restroom convenience store",
        }
        search_terms = [query.strip() if query else ""] + [filter_terms[filter_name] for filter_name in selected_filters if filter_name in filter_terms]
        payload = {
            "textQuery": " ".join(term for term in search_terms if term) or "nearby places",
            "pageSize": 10,
            "locationBias": {"circle": {"center": {"latitude": latitude, "longitude": longitude}, "radius": 3000 if "low detour" in selected_filters else 15000}},
        }
        if "open now" in selected_filters:
            payload["openNow"] = True
    elif category == "food" and food_preferences:
        endpoint = "https://places.googleapis.com/v1/places:searchText"
        payload = {
            "textQuery": f"{' '.join(food_preferences[:3])} restaurants",
            "maxResultCount": 10,
            "locationBias": {"circle": {"center": {"latitude": latitude, "longitude": longitude}, "radius": 15000}},
        }
    else:
        endpoint = "https://places.googleapis.com/v1/places:searchNearby"
        payload = {
            "includedTypes": place_types_for(preferences, category),
            "maxResultCount": 10,
            "rankPreference": "POPULARITY",
            "locationRestriction": {"circle": {"center": {"latitude": latitude, "longitude": longitude}, "radius": 15000}},
        }
    try:
        response = httpx.post(
            endpoint,
            json=payload,
            headers={
                "X-Goog-Api-Key": settings.google_maps_api_key,
                "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.rating,places.googleMapsUri",
            },
            timeout=10,
        )
        response.raise_for_status()
    except httpx.HTTPError:
        logger.exception("Google Places search failed")
        raise HTTPException(502, "Could not load nearby suggestions")
    places = [{
        "place_id": place.get("id"),
        "name": place.get("displayName", {}).get("text"),
        "address": place.get("formattedAddress"),
        "type": place.get("primaryType"),
        "rating": place.get("rating"),
        "maps_url": place.get("googleMapsUri"),
        "latitude": place.get("location", {}).get("latitude"),
        "longitude": place.get("location", {}).get("longitude"),
    } for place in response.json().get("places", [])]
    try:
        enrich_places_with_routes(places, latitude, longitude, trip)
        places.sort(key=lambda place: place.get("detour_minutes", float("inf")))
    except HTTPException:
        logger.exception("Could not add driving estimates to place suggestions")
    return {
        "ready": True,
        "center": {"latitude": latitude, "longitude": longitude},
        "preferences_received": len(preferences),
        "member_count": len(member_count),
        "places": places,
    }

@app.post("/v1/trips/{trip_id}/invitations", response_model=InvitationOut)
def create_invitation(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    membership = require_member(db, trip_id, user_id)
    if membership.role not in ("organizer", "admin"):
        raise HTTPException(403, "Only organizers and admins can invite")
    code = secrets.token_urlsafe(18)
    invite = Invitation(trip_id=trip_id, invite_code=code, expires_at=datetime.now(timezone.utc) + timedelta(days=7))
    db.add(invite)
    db.commit()
    return {"invite_code": code, "trip_id": trip_id, "invitation_link": f"roadsync://invite?code={code}"}

@app.post("/v1/trips/join")
def join_trip(payload: JoinTrip, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    invite = db.execute(select(Invitation).where(Invitation.invite_code == payload.invite_code)).scalar_one_or_none()
    if not invite:
        raise HTTPException(404, "Invitation not found")
    if invite.expires_at and invite.expires_at < datetime.now(timezone.utc):
        raise HTTPException(410, "Invitation has expired")
    if db.get(TripMember, (invite.trip_id, user_id)):
        return {"trip_id": str(invite.trip_id), "joined": True}
    db.add(TripMember(trip_id=invite.trip_id, user_id=user_id, role="member"))
    if not invite.accepted_by_user_id:
        invite.accepted_by_user_id = user_id
        invite.accepted_at = datetime.now(timezone.utc)
    db.commit()
    return {"trip_id": str(invite.trip_id), "joined": True}

@app.post("/v1/trips/{trip_id}/vehicles", response_model=VehicleOut)
def create_vehicle(trip_id: UUID, payload: VehicleCreate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    membership = require_member(db, trip_id, user_id)
    if membership.role not in ("organizer", "admin") and payload.sharing_user_id != user_id:
        raise HTTPException(403, "Members can only add a vehicle assigned to themselves")
    if payload.sharing_user_id:
        if not db.get(TripMember, (trip_id, payload.sharing_user_id)):
            raise HTTPException(422, "Location-sharing user must be a trip member")
    vehicle = Vehicle(trip_id=trip_id, name=payload.name, sharing_user_id=payload.sharing_user_id)
    db.add(vehicle)
    db.commit()
    db.refresh(vehicle)
    return {"vehicle_id": vehicle.id, "name": vehicle.name, "status": vehicle.status, "sharing_user_id": vehicle.sharing_user_id}

@app.patch("/v1/vehicles/{vehicle_id}", response_model=VehicleOut)
def update_vehicle(vehicle_id: UUID, payload: VehicleUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")
    membership = require_member(db, vehicle.trip_id, user_id)
    if membership.role not in ("organizer", "admin") and vehicle.sharing_user_id != user_id:
        raise HTTPException(403, "Only the assigned member can rename this vehicle")
    vehicle.name = payload.name
    db.commit()
    db.refresh(vehicle)
    return {"vehicle_id": vehicle.id, "name": vehicle.name, "status": vehicle.status, "sharing_user_id": vehicle.sharing_user_id}

@app.delete("/v1/vehicles/{vehicle_id}")
def delete_vehicle(vehicle_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")
    membership = require_member(db, vehicle.trip_id, user_id)
    if membership.role not in ("organizer", "admin") and vehicle.sharing_user_id != user_id:
        raise HTTPException(403, "Only the assigned member can delete this vehicle")
    db.execute(delete(VehicleLocation).where(VehicleLocation.vehicle_id == vehicle_id))
    db.execute(delete(VehicleMember).where(VehicleMember.vehicle_id == vehicle_id))
    db.delete(vehicle)
    db.commit()
    return {"deleted": True}

@app.put("/v1/vehicles/{vehicle_id}/location", response_model=VehicleLocationOut)
def update_vehicle_location(vehicle_id: UUID, payload: VehicleLocationUpdate, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")
    if vehicle.sharing_user_id != user_id:
        raise HTTPException(403, "Only the vehicle's sharing user can update its location")
    location = db.get(VehicleLocation, vehicle_id)
    if not location:
        location = VehicleLocation(vehicle_id=vehicle_id, **payload.model_dump())
        db.add(location)
    else:
        location.latitude = payload.latitude
        location.longitude = payload.longitude
        location.accuracy_m = payload.accuracy_m
        location.captured_at = payload.captured_at
        location.received_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(location)
    return {
        "vehicle_id": location.vehicle_id,
        "latitude": location.latitude,
        "longitude": location.longitude,
        "accuracy_m": location.accuracy_m,
        "captured_at": location.captured_at,
    }

@app.post("/v1/vehicles/{vehicle_id}/members")
def assign_vehicle_member(vehicle_id: UUID, user_to_assign: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")
    membership = require_member(db, vehicle.trip_id, user_id)
    if membership.role not in ("organizer", "admin"):
        raise HTTPException(403, "Only organizers and admins can assign passengers")
    if not db.get(TripMember, (vehicle.trip_id, user_to_assign)):
        raise HTTPException(422, "User must belong to the trip")
    db.merge(VehicleMember(vehicle_id=vehicle_id, user_id=user_to_assign))
    db.commit()
    return {"assigned": True}

@app.post("/v1/trips/{trip_id}/start")
def start_trip(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    membership = require_member(db, trip_id, user_id)
    if membership.role not in ("organizer", "admin"):
        raise HTTPException(403, "Only organizers and admins can start trips")
    trip = db.get(Trip, trip_id)
    trip.status = TripStatus.active
    db.commit()
    return {"trip_id": str(trip_id), "status": "active"}

@app.post("/v1/trips/{trip_id}/complete")
def complete_trip(trip_id: UUID, user_id: UUID = Depends(current_user_id), db: Session = Depends(get_db)):
    membership = require_member(db, trip_id, user_id)
    if membership.role not in ("organizer", "admin"):
        raise HTTPException(403, "Only organizers and admins can complete trips")
    trip = db.get(Trip, trip_id)
    trip.status = TripStatus.completed
    db.commit()
    return {"trip_id": str(trip_id), "status": "completed"}
