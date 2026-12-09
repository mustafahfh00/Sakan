"""Shapes for notifications, the activity timeline, dashboards, saved homes, comparison and the viewing checklist
(routers/platform.py). They mirror the same names in lib/api-spec/openapi.yaml."""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from .schemas import JsDateTime, ListingRef, RequestModel
from .schemas_rental import Viewing


class Notification(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    body: str | None
    link: str | None  # the app screen to open, e.g. /applications/<id>
    read: bool
    createdAt: JsDateTime


class NotificationList(BaseModel):
    items: list[Notification]
    unreadCount: int


class UnreadCount(BaseModel):
    count: int


class NextAction(BaseModel):
    kind: str
    title: str
    subtitle: str | None
    link: str


class DashboardCounts(BaseModel):
    pendingViewingRequests: int  # owners: requests to answer
    upcomingViewings: int
    openApplications: int
    pendingOffers: int
    activeRentals: int
    savedProperties: int
    activeListings: int
    rentedListings: int
    unreadNotifications: int


class PropertyRow(BaseModel):
    listing: ListingRef
    occupiedPlaces: int
    capacity: int
    openApplications: int
    upcomingViewings: int


class Dashboard(BaseModel):
    role: Literal["student", "owner", "admin"]
    counts: DashboardCounts
    nextActions: list[NextAction]
    upcomingViewings: list[Viewing]
    properties: list[PropertyRow]  # owners only


class ViewingChecklist(BaseModel):
    checked: list[str]
    notes: str | None


class ViewingChecklistUpdate(RequestModel):
    checked: Annotated[list[str], Field(max_length=20)]
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=3000)] | None = None

