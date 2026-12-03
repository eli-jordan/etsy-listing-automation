"""Contract layer for a listing's personalization questions.

Cassettes are spike 8's writes on draft 4630158848 (2026-12-01): two writes of
the same questions, which came back with different ids; the read after them;
and two refusals, Etsy's capital-letters filter and a labeled upload with one
slot (plan P4). The shared cases run against the HTTP client replaying them
and against the fake.
"""

from __future__ import annotations

import json
from collections.abc import Callable

import httpx
import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.personalization import (
    EtsyPersonalizationClient,
    HttpEtsyPersonalizationClient,
    PersonalizationOption,
    PersonalizationProblem,
    PersonalizationQuestion,
    PersonalizationRefusedError,
)

from tests.support.etsy_cassettes import cassette
from tests.support.http import etsy_transport

SHOP_ID = 67961328
LISTING_ID = 4630158848

PHOTO = PersonalizationQuestion(
    question_type="labeled_upload",
    question_text="Photo of your pet",
    instructions=(
        "A clear, well-lit photo with your pet's face visible. Photos or phone pictures work."
    ),
    required=True,
    max_allowed_files=2,
    options=(PersonalizationOption(label="Main photo"), PersonalizationOption(label="Extra angle")),
)
NAME = PersonalizationQuestion(
    question_type="text_input",
    question_text="Name to add (optional)",
    instructions="Up to 20 characters, e.g. your pet's name. Leave empty for no text.",
    required=False,
    max_allowed_characters=20,
)
SHOUTING = PHOTO.model_copy(
    update={
        "instructions": "A clear, well-lit photo with your pet's face visible. JPG, PNG or HEIC."
    }
)
ONE_SLOT = PHOTO.model_copy(
    update={"max_allowed_files": 1, "options": (PersonalizationOption(label="Main photo"),)}
)


# ---------------------------------------------------------------- HTTP only


def test_questions_are_written_as_the_json_body_spike_8_sent() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["method"] = request.method
        seen["path"] = request.url.path
        seen["params"] = dict(request.url.params)
        seen["body"] = json.loads(request.content)
        return httpx.Response(201, json=cassette("personalization-written.json"))

    HttpEtsyPersonalizationClient(etsy_transport(handler)).update_personalization(
        SHOP_ID, LISTING_ID, [PHOTO, NAME]
    )

    assert seen["method"] == "POST"
    assert seen["path"] == f"/v3/application/shops/{SHOP_ID}/listings/{LISTING_ID}/personalization"
    assert seen["params"] == {"supports_multiple_personalization_questions": "true"}
    assert seen["body"] == cassette("personalization-request.json")


def test_questions_are_read_from_the_unscoped_path() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        return httpx.Response(200, json=cassette("personalization-read.json"))

    HttpEtsyPersonalizationClient(etsy_transport(handler)).get_personalization(LISTING_ID)

    assert seen["path"] == f"/v3/application/listings/{LISTING_ID}/personalization"


# ------------------------------------------------- shared with the fake


def _replaying_etsy() -> Callable[[httpx.Request], httpx.Response]:
    """Etsy as spike 8 saw it, in the order it answered."""
    writes = [
        cassette("personalization-written-first.json"),
        cassette("personalization-written.json"),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json=cassette("personalization-read.json"))
        body = request.content.decode()
        if "HEIC" in body:
            return httpx.Response(400, json=cassette("personalization-refused-capitals.json"))
        if '"max_allowed_files": 1' in body or '"max_allowed_files":1' in body:
            return httpx.Response(400, json=cassette("personalization-refused-one-slot.json"))
        return httpx.Response(201, json=writes.pop(0))

    return handler


def _http() -> EtsyPersonalizationClient:
    return HttpEtsyPersonalizationClient(etsy_transport(_replaying_etsy()))


def _fake() -> EtsyPersonalizationClient:
    fake = FakeEtsyListingClient()
    fake.seed_listing(LISTING_ID, shop_id=SHOP_ID, state="draft")
    return fake


@pytest.fixture(params=[_http, _fake], ids=["http", "fake"])
def client(request: pytest.FixtureRequest) -> EtsyPersonalizationClient:
    factory: Callable[[], EtsyPersonalizationClient] = request.param
    return factory()


def _without_ids(questions: tuple[PersonalizationQuestion, ...]) -> list[dict]:
    return [q.body() for q in questions]


def test_written_questions_come_back_as_sent_with_their_apostrophes(
    client: EtsyPersonalizationClient,
) -> None:
    """Etsy answers ``pet&#39;s``; read naively, every deploy would see a change."""
    written = client.update_personalization(SHOP_ID, LISTING_ID, [PHOTO, NAME])

    assert _without_ids(written) == [PHOTO.body(), NAME.body()]
    assert all(q.question_id is not None for q in written)
    assert all(o.option_id is not None for o in written[0].options)


def test_every_write_gives_the_questions_new_ids(client: EtsyPersonalizationClient) -> None:
    """Why intake matches answers by the question text recorded at deploy."""
    first = client.update_personalization(SHOP_ID, LISTING_ID, [PHOTO, NAME])
    second = client.update_personalization(SHOP_ID, LISTING_ID, [PHOTO, NAME])

    assert {q.question_id for q in first}.isdisjoint({q.question_id for q in second})


def test_a_read_returns_what_the_last_write_left(client: EtsyPersonalizationClient) -> None:
    client.update_personalization(SHOP_ID, LISTING_ID, [PHOTO, NAME])
    last = client.update_personalization(SHOP_ID, LISTING_ID, [PHOTO, NAME])

    assert client.get_personalization(LISTING_ID) == last


def test_instructions_with_runs_of_capitals_are_refused_with_the_question_named(
    client: EtsyPersonalizationClient,
) -> None:
    with pytest.raises(PersonalizationRefusedError) as refused:
        client.update_personalization(SHOP_ID, LISTING_ID, [SHOUTING, NAME])

    assert refused.value.problems == (
        PersonalizationProblem(
            question=0,
            field="instructions",
            message="more than 1 start with 3 sequential capital letters",
        ),
    )
    assert "question 1 instructions" in str(refused.value)


def test_a_labeled_upload_with_one_slot_is_refused(client: EtsyPersonalizationClient) -> None:
    """One photo needs ``unlabeled_upload``; a labeled upload has two slots or more."""
    with pytest.raises(PersonalizationRefusedError) as refused:
        client.update_personalization(SHOP_ID, LISTING_ID, [ONE_SLOT, NAME])

    assert refused.value.problems == (
        PersonalizationProblem(
            question=0,
            field="validations",
            message="MAX_FILES validation value should be greater or equal to 2",
        ),
    )


def test_the_fake_refuses_an_unlabeled_upload_with_no_file_limit() -> None:
    """As Etsy refused the first real custom deploy's photo question (2026-12-03)."""
    fake = FakeEtsyListingClient()
    fake.seed_listing(LISTING_ID)
    no_limit = PersonalizationQuestion(
        question_type="unlabeled_upload", question_text="Main photo", required=True
    )

    with pytest.raises(PersonalizationRefusedError) as refused:
        fake.update_personalization(SHOP_ID, LISTING_ID, [no_limit, NAME])

    assert refused.value.problems == (
        PersonalizationProblem(
            question=0, field="validations", message="cannot be less than 2 items"
        ),
    )
    one_file = no_limit.model_copy(update={"max_allowed_files": 1})
    assert len(fake.update_personalization(SHOP_ID, LISTING_ID, [one_file, NAME])) == 2
