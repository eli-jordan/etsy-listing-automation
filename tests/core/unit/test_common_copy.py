"""`common-copy/*.md` front-matter parsing (AI SEO implementation plan, PR2:
"Description and common-copy boundaries").

Pure: `parse_common_copy` takes the ref (for its own error messages) and the
raw file text, and never touches a filesystem -- `Workspace.load_common_copy`
is what reads the bytes. Front matter carries `title` and `targets`, optional
`summary`, and must target `description`; anything else is a
`CommonCopyError` naming the ref.
"""

from __future__ import annotations

import pytest

from etsy_listings.core.workspace.common_copy import CommonCopyError, parse_common_copy

REF = "common-copy/comfort-colors.md"


def _doc(front_matter: str, body: str = "Printed to order on a Comfort Colors 1717 shirt.") -> str:
    return f"---\n{front_matter}\n---\n{body}"


class TestParseCommonCopy:
    def test_parses_title_targets_and_body(self) -> None:
        doc = parse_common_copy(REF, _doc("title: Comfort Colors\ntargets: [description]"))
        assert doc.title == "Comfort Colors"
        assert doc.targets == ("description",)
        assert doc.summary is None
        assert doc.body == "Printed to order on a Comfort Colors 1717 shirt."

    def test_parses_an_optional_summary(self) -> None:
        doc = parse_common_copy(
            REF, _doc("title: Comfort Colors\ntargets: [description]\nsummary: Fit and care.")
        )
        assert doc.summary == "Fit and care."

    def test_a_multi_line_body_survives_intact(self) -> None:
        doc = parse_common_copy(
            REF, _doc("title: Comfort Colors\ntargets: [description]", body="Line one.\nLine two.")
        )
        assert doc.body == "Line one.\nLine two."

    @pytest.mark.parametrize(
        ("text", "match"),
        [
            pytest.param(
                "title: Comfort Colors\ntargets: [description]\n---\nBody.",
                "front matter",
                id="missing-leading-delimiter",
            ),
            pytest.param(
                "---\ntitle: Comfort Colors\ntargets: [description]\nBody.",
                "closed",
                id="unclosed-front-matter",
            ),
            pytest.param(_doc("title: [unterminated"), "YAML", id="not-valid-yaml"),
            pytest.param(_doc("- just\n- a\n- list"), "mapping", id="not-a-mapping"),
            pytest.param(_doc("targets: [description]"), "title", id="missing-title"),
            pytest.param(_doc('title: ""\ntargets: [description]'), "title", id="blank-title"),
            pytest.param(_doc("title: Comfort Colors"), "targets", id="missing-targets"),
            pytest.param(_doc("title: Comfort Colors\ntargets: []"), "targets", id="empty-targets"),
            pytest.param(
                _doc("title: Comfort Colors\ntargets: [tags]"),
                "description",
                id="targets-missing-description",
            ),
            pytest.param(
                _doc("title: Comfort Colors\ntargets: [description]\nsummary: [1, 2]"),
                "summary",
                id="non-string-summary",
            ),
            pytest.param(_doc("targets: [description]"), REF, id="the-error-names-the-ref"),
            pytest.param(
                _doc("title: Proof\ntargets: [buyer-message]"),
                "names the messages it serves",
                id="a-buyer-message-must-name-its-kind",
            ),
            pytest.param(
                _doc("title: Comfort Colors\ntargets: [description, proof]"),
                "buyer-message",
                id="a-message-kind-without-the-buyer-message-target",
            ),
        ],
    )
    def test_malformed_front_matter_is_an_error(self, text: str, match: str) -> None:
        with pytest.raises(CommonCopyError, match=match):
            parse_common_copy(REF, text)


class TestBuyerMessageTarget:
    """Customizable designs technical design, *Buyer message templates*: a
    second target, ``buyer-message``, beside the message kinds the file serves."""

    def test_parses_a_buyer_message_and_its_kind(self) -> None:
        doc = parse_common_copy(
            "common-copy/buyer_messages/default-proof.md",
            _doc("title: Proof\ntargets: [buyer-message, proof]", body="Hi {shop_name}"),
        )
        assert doc.targets == ("buyer-message", "proof")
        assert doc.kinds == ("proof",)
        assert doc.body == "Hi {shop_name}"

    def test_a_buyer_message_may_serve_several_kinds(self) -> None:
        doc = parse_common_copy(
            REF, _doc("title: Proofs\ntargets: [buyer-message, proof, revised-proof]")
        )
        assert doc.kinds == ("proof", "revised-proof")

    def test_a_description_has_no_message_kind(self) -> None:
        doc = parse_common_copy(REF, _doc("title: Comfort Colors\ntargets: [description]"))
        assert doc.kinds == ()
