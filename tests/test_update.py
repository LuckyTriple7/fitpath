"""Update-Anzeige: Vergleich der Versionen und Ausgabe in /api/state."""

import asyncio

import httpx2
import pytest

from app import db, main, update


def rel(tag, **kw):
    return {"tag_name": tag, "body": f"- Neu in {tag}", "draft": False, "prerelease": False, **kw}


def test_newer_compares_numbers_and_skips_drafts():
    got = update.newer([rel("v0.9.0"), rel("v0.10.0"), rel("v0.10.1"), rel("v1.0.0", draft=True),
                        rel("v2.0.0", prerelease=True), rel("latest"), rel("v0.35.0")], "0.10.0")
    assert [r["version"] for r in got] == ["0.35.0", "0.10.1"]
    assert got[0]["notes"] == "- Neu in v0.35.0"


@pytest.mark.parametrize("data", [None, {"message": "rate limit"}, [None, {}], []])
def test_newer_survives_odd_answers(data):
    assert update.newer(data, "0.35.0") == []


def test_check_fills_state_and_keeps_it_on_error(monkeypatch):
    monkeypatch.setattr(update, "_releases", [])
    real, answers = httpx2.AsyncClient, [httpx2.Response(200, json=[rel("v999.0.0")]), httpx2.Response(403)]
    monkeypatch.setattr(httpx2, "AsyncClient",
                        lambda **kw: real(transport=httpx2.MockTransport(lambda req: answers.pop(0)), **kw))
    asyncio.run(update.check())
    with pytest.raises(httpx2.HTTPStatusError):
        asyncio.run(update.check())
    db.init()
    with db.connect() as conn:
        assert [r["version"] for r in main._state(conn)["update"]] == ["999.0.0"]
