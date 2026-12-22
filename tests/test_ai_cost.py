"""KI-Kosten: aus dem LiteLLM-Header je Tag summieren."""

import asyncio

import httpx2
import pytest

from app import ai, db


@pytest.fixture(autouse=True)
def empty():
    db.init()
    with db.connect() as conn:
        conn.execute("DELETE FROM ai_cost")


def ask(monkeypatch, cost):
    headers = {} if cost is None else {"x-litellm-response-cost": cost}
    real = httpx2.AsyncClient
    with monkeypatch.context() as m:
        m.setattr(httpx2, "AsyncClient", lambda **kw: real(transport=httpx2.MockTransport(
            lambda req: httpx2.Response(200, headers=headers, json={"choices": [{"message": {"content": "ok"}}]})), **kw))
        assert asyncio.run(ai._complete("s", "u")) == "ok"


def test_costs_per_day_month_total(monkeypatch):
    monkeypatch.setattr(db, "today", lambda: "2026-12-22")
    with db.connect() as conn:
        conn.executemany("INSERT INTO ai_cost VALUES (?, ?, ?)", [("2026-11-30", 1.0, 5), ("2026-12-01", 0.5, 2)])
    ask(monkeypatch, "0.002")
    ask(monkeypatch, "2e-3")
    with db.connect() as conn:
        c = ai.costs(conn)
    assert (round(c["today"]["usd"], 6), c["today"]["calls"]) == (0.004, 2)
    assert (round(c["month"]["usd"], 6), c["month"]["calls"]) == (0.504, 4)
    assert (round(c["total"]["usd"], 6), c["total"]["calls"]) == (1.504, 9)
    assert c["since"] == "2026-11-30"


@pytest.mark.parametrize("cost", [None, "", "None", "nan", "inf", "-1"])
def test_missing_or_odd_cost_is_ignored(monkeypatch, cost):
    ask(monkeypatch, cost)
    with db.connect() as conn:
        assert ai.costs(conn)["since"] is None
