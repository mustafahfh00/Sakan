"""Shared steps for the rental tests (opening an owner's hours, booking, applying, making offers)."""

import datetime as dt

ALL_WEEK = [{"kind": "available", "weekday": d, "startTime": "09:00", "endTime": "20:00"} for d in range(7)]


def in_days(days: int) -> str:
    return (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=days)).isoformat()


def open_hours(client, owner, *, auto_confirm=False, slot=30, buffer=0, rules=None):
    """The owner offers viewings every day 09:00-20:00 (or the given rules)."""
    r = client.put("/api/me/availability", headers=owner, json={"rules": rules if rules is not None else ALL_WEEK})
    assert r.status_code == 200, r.json()
    r = client.put("/api/me/viewing-settings", headers=owner, json={
        "slotMinutes": slot, "bufferMinutes": buffer, "autoConfirm": auto_confirm, "minNoticeHours": 0, "horizonDays": 21})
    assert r.status_code == 200, r.json()


def slots(client, student, listing):
    r = client.get(f"/api/listings/{listing['id']}/viewing-slots", headers=student)
    assert r.status_code == 200, r.json()
    return r.json()


def book(client, student, listing, index=0, **extra):
    chosen = slots(client, student, listing)["slots"][index]
    return client.post("/api/viewings", headers=student,
                       json={"listingId": listing["id"], "scheduledAt": chosen["startsAt"], **extra})


def apply(client, student, listing, **extra):
    payload = {"listingId": listing["id"], "moveInDate": (dt.date.today() + dt.timedelta(days=10)).isoformat(),
               "leaseMonths": 3, "occupants": 1, "message": "Quiet student", **extra}
    return client.post("/api/applications", headers=student, json=payload)


def offer_body(listing, **extra):
    return {"rentAmount": 300000, "currency": "IQD", "depositAmount": 300000,
            "startDate": (dt.date.today() + dt.timedelta(days=10)).isoformat(), "leaseMonths": 3, "occupants": 1,
            "includedUtilities": ["water"], "additionalCharges": [], "rules": "No smoking", **extra}


def send_offer(client, owner, application, listing, **extra):
    r = client.post(f"/api/applications/{application['id']}/offers", headers=owner, json=offer_body(listing, **extra))
    assert r.status_code == 201, r.json()
    return r.json()


def accepted_agreement(client, student, owner, listing, **offer_extra):
    """application -> offer -> accepted: returns (application, contract) with the agreement waiting for acknowledgment."""
    application = apply(client, student, listing).json()
    offered = send_offer(client, owner, application, listing, **offer_extra)
    answered = client.post(f"/api/offers/{offered['offers'][0]['id']}/respond", headers=student, json={"action": "accept"})
    assert answered.status_code == 200, answered.json()
    contract_id = answered.json()["contractId"]
    return answered.json(), client.get(f"/api/contracts/{contract_id}", headers=student).json()


def acknowledge(client, who, contract, name="Full Name"):
    return client.post(f"/api/contracts/{contract['id']}/sign", headers=who,
                       json={"signatureName": name, "version": contract["version"]})


def active_contract(client, student, owner, listing, **offer_extra):
    _, contract = accepted_agreement(client, student, owner, listing, **offer_extra)
    assert acknowledge(client, owner, contract, "Owner Name").status_code == 200
    done = acknowledge(client, student, contract, "Student Name")
    assert done.status_code == 200, done.json()
    return done.json()
