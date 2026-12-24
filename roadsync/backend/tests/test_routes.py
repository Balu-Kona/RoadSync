from app import main


def test_google_duration_seconds_parses_google_route_duration():
    assert main.google_duration_seconds("123.6s") == 124
    assert main.google_duration_seconds("0s") == 0
    assert main.google_duration_seconds(None) == 0
    assert main.google_duration_seconds("invalid") == 0


def test_route_summary_returns_total_and_first_leg_metrics(monkeypatch):
    captured = {}

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "routes": [{
                    "distanceMeters": 3218,
                    "duration": "600s",
                    "legs": [{"distanceMeters": 1609, "duration": "240s"}],
                }]
            }

    def fake_post(url, **kwargs):
        captured["url"] = url
        captured["payload"] = kwargs["json"]
        return FakeResponse()

    monkeypatch.setattr(main.settings, "google_maps_api_key", "test-key")
    monkeypatch.setattr(main.httpx, "post", fake_post)

    result = main.route_summary(40.0, -73.0, 41.0, -74.0, (40.5, -73.5))

    assert captured["url"] == main.ROUTES_ENDPOINT
    assert captured["payload"]["intermediates"]
    assert result == {
        "distance_meters": 3218,
        "duration_seconds": 600,
        "first_leg_distance_meters": 1609,
        "first_leg_duration_seconds": 240,
    }
