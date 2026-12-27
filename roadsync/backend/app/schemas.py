from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, Field

class DevUserCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    email: str | None = None

class UserOut(BaseModel):
    user_id: UUID
    display_name: str
    email: str | None

class UserUpdate(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)

class PushTokenUpsert(BaseModel):
    token: str = Field(min_length=1, max_length=255)
    platform: str = Field(min_length=1, max_length=20)

class TripPhotoUpload(BaseModel):
    data_base64: str = Field(min_length=1, max_length=15_000_000)
    content_type: str = Field(min_length=1, max_length=100)
    filename: str | None = Field(default=None, max_length=255)
    caption: str | None = Field(default=None, max_length=300)
    album_id: UUID | None = None

class TripAlbumCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)

class TripPhotoReactionUpdate(BaseModel):
    emoji: str = Field(pattern="^(love|laugh|like)$")

class TripCheckInCreate(BaseModel):
    kind: str = Field(pattern="^(arrived|fuel|restroom|running_late|need_help)$")

class TripMeetupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)

class TripMeetupStatusUpdate(BaseModel):
    status: str = Field(pattern="^(on_my_way|here)$")

class DestinationIn(BaseModel):
    name: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)

class TripCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    destination: DestinationIn
    departure_at: datetime | None = None
    route_mode: str = "flexible"
    max_vehicles: int = Field(default=5, ge=1, le=20)

class TripOut(BaseModel):
    trip_id: UUID
    name: str
    destination_name: str
    destination_lat: float
    destination_lng: float
    status: str
    route_mode: str

class JoinTrip(BaseModel):
    invite_code: str

class VehicleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    sharing_user_id: UUID | None = None

class VehicleOut(BaseModel):
    vehicle_id: UUID
    name: str
    status: str
    sharing_user_id: UUID | None

class VehicleUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)

class VehicleLocationUpdate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0)
    captured_at: datetime

class VehicleLocationOut(BaseModel):
    vehicle_id: UUID
    latitude: float
    longitude: float
    accuracy_m: float | None
    captured_at: datetime

class InvitationOut(BaseModel):
    invite_code: str
    trip_id: UUID
    invitation_link: str

class MessageCreate(BaseModel):
    body: str = Field(default="", max_length=1000)
    attachment_data_base64: str | None = Field(default=None, max_length=15_000_000)
    attachment_content_type: str | None = Field(default=None, max_length=100)
    attachment_filename: str | None = Field(default=None, max_length=255)
    giphy_media_url: str | None = Field(default=None, max_length=1000)

class StopProposalCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: str = Field(default="other", max_length=30)

class StopVoteCreate(BaseModel):
    vote: str = Field(pattern="^(yes|no)$")

class TripPlanCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    details: str | None = Field(default=None, max_length=500)

class PackingItemCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    quantity: int = Field(default=1, ge=1, le=99)
    assigned_user_id: UUID | None = None

class PackingItemUpdate(BaseModel):
    is_packed: bool

class TripPreferenceUpsert(BaseModel):
    travel_group: str = Field(default="friends", min_length=1, max_length=30)
    pace: str = Field(default="balanced", min_length=1, max_length=30)
    interests: list[str] = Field(default_factory=list, max_length=10)
    food_preferences: str | None = Field(default=None, max_length=300)
    budget: str = Field(default="flexible", min_length=1, max_length=30)

class PollCreate(BaseModel):
    question: str = Field(min_length=1, max_length=180)
    category: str = Field(default="other", min_length=1, max_length=30)
    options: list[str] = Field(min_length=2, max_length=6)

class PollResponseCreate(BaseModel):
    option_id: UUID
