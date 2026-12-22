# RoadSync

Cross-platform group road-trip coordination starter monorepo.

## Included in this starter
- FastAPI backend with trip, membership, invitation and vehicle endpoints
- PostgreSQL + PostGIS and Redis via Docker Compose
- SQLAlchemy 2 models and Alembic migration
- React Native / Expo TypeScript starter with Home, Create Trip and Trip Dashboard screens
- API contract documented by FastAPI at `/docs`

## Prerequisites
- Docker Desktop
- Node.js 20+
- Expo-compatible iOS Simulator / Android Emulator or physical device
- (Optional) Python 3.12+ for running the API outside Docker

## Start the backend
```bash
cp .env.example .env
docker compose up --build
```
API: http://localhost:8000  
OpenAPI: http://localhost:8000/docs  
Health: http://localhost:8000/health

The API currently uses a **development identity header** (`X-User-Id`) to make local testing easy. This is not production authentication. Replace it with Firebase ID-token verification before exposing the app publicly.

## Start the mobile app
```bash
cd mobile
npm install
```
Set `EXPO_PUBLIC_API_URL`:
- iOS simulator: `http://localhost:8000`
- Android emulator: `http://10.0.2.2:8000`
- Physical phone: `http://YOUR_COMPUTER_LAN_IP:8000`

Then:
```bash
npx expo start
```

## Example API flow
1. `POST /v1/users/dev-bootstrap` with `{"display_name":"Trip Organizer"}`
2. Use returned `user_id` as `X-User-Id`.
3. `POST /v1/trips` to create a trip.
4. `POST /v1/trips/{trip_id}/invitations` to create an invite.
5. `POST /v1/trips/join` with invite code as another user.
6. `POST /v1/trips/{trip_id}/vehicles` to add cars.
7. `GET /v1/trips/{trip_id}` to view the dashboard.

## Important next engineering steps
1. Replace development identity with Firebase Authentication.
2. Add authorization tests and rate limiting.
3. Add GPS ingestion, WebSocket fanout and stale-location handling.
4. Build the Google vs Mapbox native navigation proof of concept. Native navigation SDKs require native configuration; this Expo starter intentionally does not pretend turn-by-turn navigation is already integrated.
5. Implement routing-matrix-backed common-stop optimization and explicit stop approval.
6. Add privacy consent, retention jobs, audit logging and production secrets management.

## Repository layout
```text
roadsync/
  backend/
    app/
    alembic/
    tests/
  mobile/
    src/
  docker-compose.yml
  .env.example
```
