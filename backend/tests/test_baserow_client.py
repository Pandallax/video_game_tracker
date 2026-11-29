import os

os.environ.setdefault("BASEROW_URL", "http://example.invalid")
os.environ.setdefault("BASEROW_API_TOKEN", "test")
os.environ.setdefault("APP_USERNAME", "test")
os.environ.setdefault("APP_PASSWORD", "test")
os.environ.setdefault("SESSION_SECRET", "test")

import asyncio

from app.baserow.client import BaserowClient

TABLE = 1234
ROWS_URL = f"http://example.invalid/api/database/rows/table/{TABLE}/"


def _page(results, count=None):
    return {"results": results, "count": count if count is not None else len(results)}


def test_list_rows_caches_unfiltered_reads(respx_mock):
    route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    client = BaserowClient()

    first = asyncio.run(client.list_rows(TABLE))
    second = asyncio.run(client.list_rows(TABLE))

    assert first == second == [{"id": 1}]
    assert route.call_count == 1


def test_list_rows_with_filters_is_never_cached(respx_mock):
    route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE, filters={"search": "halo"}))
    asyncio.run(client.list_rows(TABLE, filters={"search": "halo"}))

    assert route.call_count == 2


def test_create_row_invalidates_the_cache(respx_mock):
    list_route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    respx_mock.post(ROWS_URL).respond(200, json={"id": 2})
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.create_row(TABLE, {"name": "new"}))
    asyncio.run(client.list_rows(TABLE))

    assert list_route.call_count == 2


def test_update_row_invalidates_the_cache(respx_mock):
    list_route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    respx_mock.patch(f"{ROWS_URL}1/").respond(200, json={"id": 1})
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.update_row(TABLE, 1, {"name": "changed"}))
    asyncio.run(client.list_rows(TABLE))

    assert list_route.call_count == 2


def test_delete_row_invalidates_the_cache(respx_mock):
    list_route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    respx_mock.delete(f"{ROWS_URL}1/").respond(204)
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.delete_row(TABLE, 1))
    asyncio.run(client.list_rows(TABLE))

    assert list_route.call_count == 2


def test_batch_write_methods_invalidate_the_cache(respx_mock):
    list_route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    respx_mock.post(f"{ROWS_URL}batch/").respond(200, json={"items": [{"id": 2}]})
    respx_mock.patch(f"{ROWS_URL}batch/").respond(200, json={"items": [{"id": 1}]})
    respx_mock.post(f"{ROWS_URL}batch-delete/").respond(204)
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.batch_create_rows(TABLE, [{"name": "a"}]))
    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.batch_update_rows(TABLE, [{"id": 1, "name": "b"}]))
    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.batch_delete_rows(TABLE, [1]))
    asyncio.run(client.list_rows(TABLE))

    assert list_route.call_count == 4


def test_cache_expires_after_ttl(respx_mock, monkeypatch):
    import app.baserow.client as client_module

    route = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    client = BaserowClient()

    now = [1000.0]
    monkeypatch.setattr(client_module.time, "monotonic", lambda: now[0])

    asyncio.run(client.list_rows(TABLE))
    now[0] += client_module.LIST_ROWS_CACHE_SECONDS + 1
    asyncio.run(client.list_rows(TABLE))

    assert route.call_count == 2


def test_different_tables_cache_independently(respx_mock):
    other_table = 5678
    other_url = f"http://example.invalid/api/database/rows/table/{other_table}/"
    route_a = respx_mock.get(ROWS_URL).respond(200, json=_page([{"id": 1}]))
    route_b = respx_mock.get(other_url).respond(200, json=_page([{"id": 2}]))
    client = BaserowClient()

    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.list_rows(other_table))
    asyncio.run(client.list_rows(TABLE))
    asyncio.run(client.list_rows(other_table))

    assert route_a.call_count == 1
    assert route_b.call_count == 1
