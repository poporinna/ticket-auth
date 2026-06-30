"""
Turnstile gate — behaviour tests.

These exercise the full lodge -> cross-reference -> adjudicate -> settle path with
a mocked jury, plus the guard rails (validation, ordering) and the validator
agreement logic.
"""

import json
from pathlib import Path

GATE = str(Path(__file__).resolve().parents[1] / "backend" / "ticket-auth.py")

# A stub long enough to clear the 20-char minimum.
STUB = "Holder stub: serial SN-7781, section C, seat 19, gate 4, full price"
REGISTRY = "Registry row SN-7781 -> section C, seat 19, status valid, full price tier"


def jury_says(rationale="serial, seat and event line up with the matching row", **signals):
    vector = {"clone": 0, "absent": 0, "seat": 0, "event": 0, "void": 0, "tier": 0}
    vector.update(signals)
    return json.dumps({"signals": vector, "rationale": rationale})


def test_a_concordant_stub_is_admitted(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says())
    gate.cross_reference(0)
    assert gate.get_verdict(0) == "VALID"

    gate.adjudicate(0)
    gate.settle_gate(0)

    matter = gate.get_matter(0)
    assert matter.admitted is True
    assert matter.cancelled is False


def test_a_lone_anomaly_goes_to_manual_review(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    # One seat conflict and nothing else -> the CHECK tier.
    direct_vm.mock_llm(r"ticket-authenticity", jury_says(seat=1, rationale="seat on stub differs from row"))
    gate.cross_reference(0)
    gate.adjudicate(0)
    gate.settle_gate(0)

    assert gate.get_verdict(0) == "CHECK"
    held = gate.get_matter(0)
    assert held.admitted is False and held.cancelled is False
    # next||crossed||adjudicated||fraudulent||review
    assert gate.get_stats().split("||")[-1] == "1"


def test_two_red_flags_get_the_stub_cancelled(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says(clone=1, void=1, rationale="cloned serial, already redeemed"))
    gate.cross_reference(0)
    gate.adjudicate(0)
    gate.settle_gate(0)

    assert gate.get_verdict(0) == "FRAUDULENT"
    assert gate.get_matter(0).cancelled is True
    assert gate.get_stats().split("||")[3] == "1"  # fraudulent tally


def test_breakdown_reports_each_category(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says(absent=1, tier=2))
    gate.cross_reference(0)
    assert gate.get_breakdown(0) == "clone=0|absent=1|seat=0|event=0|void=0|tier=2|total=3"


def test_the_gate_refuses_empty_or_thin_submissions(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice

    with direct_vm.expect_revert("event is required"):
        gate.lodge_stub("", "Old Docks", STUB, REGISTRY)

    with direct_vm.expect_revert("ticket stub is too short"):
        gate.lodge_stub("Night Market Live", "Old Docks", "too short", REGISTRY)


def test_stages_cannot_be_jumped(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    # Adjudicating before the jury has run makes no sense.
    with direct_vm.expect_revert("not cross-referenced"):
        gate.adjudicate(0)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says())
    gate.cross_reference(0)
    with direct_vm.expect_revert("already cross-referenced"):
        gate.cross_reference(0)


def test_validators_follow_the_leader_on_the_same_tier(direct_vm, deploy, direct_alice):
    gate = deploy(GATE)
    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says(seat=1))
    gate.cross_reference(0)

    # Re-running with the same reading lands on the same CHECK tier -> agree.
    assert direct_vm.run_validator() is True

    # A validator that now sees a clean stub disagrees with the leader's CHECK.
    direct_vm.clear_mocks()
    direct_vm.mock_llm(r"ticket-authenticity", jury_says())
    assert direct_vm.run_validator() is False


def test_the_tally_follows_several_tickets(direct_vm, deploy, direct_alice, direct_bob):
    gate = deploy(GATE)

    direct_vm.sender = direct_alice
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)
    direct_vm.sender = direct_bob
    gate.lodge_stub("Night Market Live", "Old Docks", STUB, REGISTRY)

    direct_vm.mock_llm(r"ticket-authenticity", jury_says())
    gate.cross_reference(0)
    direct_vm.clear_mocks()
    direct_vm.mock_llm(r"ticket-authenticity", jury_says(clone=1, absent=1))
    gate.cross_reference(1)

    gate.adjudicate(0)
    gate.adjudicate(1)

    nxt, crossed, adjudicated, fraudulent, review = gate.get_stats().split("||")
    assert (nxt, crossed, adjudicated, fraudulent) == ("2", "2", "2", "1")
