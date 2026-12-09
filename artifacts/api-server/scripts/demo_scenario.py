"""Repeatable DEMO scenario for the supervisor (clearly demo data, uses the real API so every rule is exercised).

    python scripts/demo_scenario.py [http://localhost:8080] [owner_email] [student_email] [password]

Needs a running server and the two demo accounts (the owner must own at least one active listing).
It can be run again and again: it uses the next free time slot and skips steps that are already done.

Story: owner opens viewing hours -> student sets class times -> student books a viewing (matched slot)
-> owner confirms -> student suggests a new time -> owner accepts -> viewing done -> student applies
-> owner reviews and asks a question -> student answers -> owner sends offer v1 -> student asks for changes
-> owner sends v2 -> student accepts -> both acknowledge the SAME version -> rental active, home rented
-> student reports a payment -> owner confirms it -> student saves the home and reports a maintenance issue.
"""

import datetime as dt
import sys

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
OWNER = sys.argv[2] if len(sys.argv) > 2 else "demo.owner@example.com"
STUDENT = sys.argv[3] if len(sys.argv) > 3 else "demo.student@example.com"
PASSWORD = sys.argv[4] if len(sys.argv) > 4 else "Passw0rd!x"

http = httpx.Client(base_url=BASE, timeout=20)


def login(email: str) -> dict:
    r = http.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['accessToken']}"}


def step(title: str, response: httpx.Response, ok=(200, 201, 204)) -> dict | None:
    good = response.status_code in ok
    detail = "" if good else f"  -> {response.status_code} {response.text[:160]}"
    print(f"{'✔' if good else '✘'} {title}{detail}")
    if not good or not response.content or 'json' not in response.headers.get('content-type', ''):
        return None
    return response.json()


def main() -> None:
    owner, student = login(OWNER), login(STUDENT)
    mine = http.get("/api/me/listings", headers=owner).json()
    listings = [x for x in (mine if isinstance(mine, list) else mine.get("items", [])) if x["status"] == "active"]
    if not listings:
        created = step("Owner posts a DEMO home (none existed)", http.post("/api/listings", headers=owner, json={
            "type": "apartment", "title": "DEMO: Furnished flat near AUIS", "rentAmount": 600000, "currency": "IQD",
            "description": "Demo data created by scripts/demo_scenario.py. Bright furnished flat, two minutes from the main road.",
            "billsIncluded": ["water"], "deposit": 600000, "bedrooms": 2, "bathrooms": 1, "furnished": "yes", "maxOccupants": 2,
            "genderPreference": "any", "neighborhoodId": 1, "addressText": "Goizha (demo)", "lat": 35.559, "lng": 45.439,
            "showExactLocation": False, "amenities": ["AC"], "availableFrom": dt.date.today().isoformat(),
            "photos": [], "minRentalMonths": 3, "estimatedUtilities": 40000, "rules": "No smoking."}))
        if not created:
            raise SystemExit("Could not create a demo listing.")
        listings = [created]
    listing = listings[0]
    print(f"Listing: {listing['title']}")

    week = [{"kind": "available", "weekday": d, "startTime": "10:00", "endTime": "18:00"} for d in range(7)]
    step("Owner opens viewing hours (10:00-18:00, every day)", http.put("/api/me/availability", headers=owner, json={"rules": week}))
    step("Owner settings: 30 min visits, 15 min break, approval needed",
         http.put("/api/me/viewing-settings", headers=owner, json={"slotMinutes": 30, "bufferMinutes": 15, "autoConfirm": False, "minNoticeHours": 2, "horizonDays": 21}))
    classes = [{"kind": "busy", "weekday": d, "startTime": "10:00", "endTime": "13:00", "label": "Classes"} for d in range(0, 5)]
    step("Student adds class times (private)", http.put("/api/me/availability", headers=student, json={"rules": classes}))

    slots = http.get(f"/api/listings/{listing['id']}/viewing-slots", headers=student).json()["slots"]
    print(f"  {len(slots)} matching slots; the first is {slots[0]['startsAt']}")
    viewing = step("Student books the first matching slot", http.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": slots[0]["startsAt"], "mode": "in_person"}))
    if viewing:
        step("Owner confirms", http.post(f"/api/viewings/{viewing['id']}/respond", headers=owner, json={"action": "confirm"}))
        alt = http.get(f"/api/viewings/{viewing['id']}/reschedule-slots", headers=student).json()["slots"]
        if alt:
            step("Student suggests another time", http.post(f"/api/viewings/{viewing['id']}/reschedule", headers=student, json={"scheduledAt": alt[-1]["startsAt"]}))
            step("Owner accepts the new time", http.post(f"/api/viewings/{viewing['id']}/reschedule/respond", headers=owner, json={"accept": True}))
        step("Calendar file (.ics) is available", http.get(f"/api/viewings/{viewing['id']}/calendar.ics", headers=student))

    start = (dt.date.today() + dt.timedelta(days=14)).isoformat()
    application = step("Student applies", http.post("/api/applications", headers=student, json={
        "listingId": listing["id"], "moveInDate": start, "leaseMonths": 6, "occupants": 1,
        "budgetMonthly": listing["rentAmount"], "livingWithRoommates": False, "message": "Quiet student, no pets."}))
    if not application:
        print("An application for this home already exists; open it in the app to continue the story.")
        return
    aid = application["id"]
    step("Owner starts reviewing", http.post(f"/api/applications/{aid}/review", headers=owner, json={"action": "under_review"}))
    step("Owner asks a question", http.post(f"/api/applications/{aid}/review", headers=owner, json={"action": "request_clarification", "note": "Will you stay during the summer?"}))
    step("Student answers", http.post(f"/api/applications/{aid}/clarify", headers=student, json={"reply": "Yes, all year."}))

    terms = {"rentAmount": listing["rentAmount"], "currency": listing["currency"], "depositAmount": listing["rentAmount"],
             "startDate": start, "leaseMonths": 6, "occupants": 1, "includedUtilities": ["water"], "additionalCharges": [],
             "paymentFrequency": "monthly", "rentDueDay": 1, "rules": "No smoking.", "validDays": 7}
    v1 = step("Owner sends offer v1", http.post(f"/api/applications/{aid}/offers", headers=owner, json=terms))
    step("Student asks for changes", http.post(f"/api/offers/{v1['offers'][0]['id']}/respond", headers=student, json={"action": "request_changes", "note": "Can the deposit be half?"}))
    terms["depositAmount"] = listing["rentAmount"] // 2
    v2 = step("Owner sends offer v2 (v1 becomes superseded)", http.post(f"/api/applications/{aid}/offers", headers=owner, json=terms))
    answered = step("Student accepts v2", http.post(f"/api/offers/{v2['offers'][0]['id']}/respond", headers=student, json={"action": "accept"}))
    cid = answered["contractId"]
    contract = http.get(f"/api/contracts/{cid}", headers=student).json()
    print(f"  Agreement {contract['referenceNo']} version {contract['version']}")
    step("Owner acknowledges this version", http.post(f"/api/contracts/{cid}/sign", headers=owner, json={"signatureName": "Demo Owner", "version": contract["version"]}))
    step("Student acknowledges the same version", http.post(f"/api/contracts/{cid}/sign", headers=student, json={"signatureName": "Demo Student", "version": contract["version"]}))
    print(f"  PDF record: {http.get(f'/api/contracts/{cid}/pdf', headers=student).status_code}")

    payments = http.get(f"/api/contracts/{cid}/payments", headers=student).json()
    if payments:
        step("Student reports a payment", http.post(f"/api/payments/{payments[0]['id']}/report", headers=student, json={"method": "cash"}))
        step("Owner confirms it was received", http.post(f"/api/payments/{payments[0]['id']}/confirm", headers=owner))
    step("Student saves the home", http.put(f"/api/favorites/{listing['id']}", headers=student))
    step("Student reports a maintenance issue", http.post("/api/maintenance", headers=student, json={"contractId": cid, "category": "plumbing", "title": "Slow kitchen tap", "description": "Water pressure is low."}))
    unread = http.get("/api/notifications/unread-count", headers=owner).json()
    print(f"Done. Owner unread notifications: {unread}")


if __name__ == "__main__":
    main()
