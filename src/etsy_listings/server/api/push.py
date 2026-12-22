"""The push API the Home Screen app turns notifications on with (ADR-0072). A subscription's
endpoint is a secret capability URL, so no answer carries one."""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field

from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.receipts import shown as receipts
from etsy_listings.core.push.devices import Device, Subscription
from etsy_listings.core.push.keys import vapid_keys
from etsy_listings.core.push.samples import SampleKind, sample_push
from etsy_listings.core.push.sender import deliver
from etsy_listings.core.push.wording import turned_on
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel, from_object

router = APIRouter(prefix="/api/push", tags=["push"])

_NO_DEVICE = "No device with that id has notifications on"
_NOT_HTTPS = "Notifications need the app's HTTPS address (Tailscale Serve), not a plain http: one"


class PushDevice(ApiModel):
    id: str
    name: str
    created_at: datetime
    last_reached_at: datetime | None
    """When the push service last accepted a push for it."""


class PushOverview(ApiModel):
    public_key: str
    """The server's VAPID public key: ``PushManager.subscribe``'s ``applicationServerKey``."""
    devices: list[PushDevice]


class NewDevice(ApiModel):
    subscription: Subscription
    """``PushSubscription.toJSON()``; its ``expirationTime`` is ignored."""
    name: str = Field("Device", min_length=1, max_length=40)
    """What the device list calls it, such as "iPhone"."""


class DeviceLookup(ApiModel):
    endpoint: str


class PushDelivery(ApiModel):
    ok: bool
    status: int | None
    """The push service's HTTP status; ``None`` when it wasn't reached."""
    gone: bool
    """The push service no longer knows the subscription, so the device was removed."""
    reason: str
    """Why it failed, short enough to show; empty when ``ok``."""


def _shown(device: Device) -> PushDevice:
    return from_object(PushDevice, device)


def _found(request: Request, device_id: str) -> Device:
    device = app_state.services(request).push_devices.find(device_id)
    if device is None:
        raise HTTPException(status_code=404, detail=_NO_DEVICE)
    return device


def _https_origin(request: Request) -> str:
    """The origin the app was opened on, where a tap opens it and the VAPID ``sub``. iOS only
    lets a Home Screen app on a trusted HTTPS origin subscribe."""
    origin = request.headers.get("origin", "")
    parts = urlsplit(origin)
    if parts.scheme != "https" or not parts.hostname:
        raise HTTPException(status_code=400, detail=_NOT_HTTPS)
    return f"{parts.scheme}://{parts.netloc}"


@router.get("")
def push_overview(request: Request) -> PushOverview:
    """The VAPID public key, made on first use, and the devices with notifications on."""
    return PushOverview(
        public_key=vapid_keys(app_state.workspace(request)).public_key,
        devices=[_shown(d) for d in app_state.services(request).push_devices.all()],
    )


@router.post(
    "/devices",
    status_code=201,
    responses=refusals({400: "The request didn't come from an HTTPS origin"}),
)
def add_device(request: Request, body: NewDevice) -> PushDevice:
    """Keep this browser's subscription; one with the same endpoint is replaced."""
    origin = _https_origin(request)
    if urlsplit(body.subscription.endpoint).scheme != "https":
        raise HTTPException(status_code=400, detail="A push endpoint is an https: address")
    device = app_state.services(request).push_devices.add(
        body.subscription, name=body.name, origin=origin, now=datetime.now(UTC)
    )
    return _shown(device)


@router.post("/devices/lookup", responses=refusals({404: _NO_DEVICE}))
def lookup_device(request: Request, body: DeviceLookup) -> PushDevice:
    """Whether this browser's subscription is still registered, asked at start."""
    device = app_state.services(request).push_devices.by_endpoint(body.endpoint)
    if device is None:
        raise HTTPException(status_code=404, detail=_NO_DEVICE)
    return _shown(device)


@router.delete("/devices/{device_id}", status_code=204, responses=refusals({404: _NO_DEVICE}))
def remove_device(request: Request, device_id: str) -> Response:
    if not app_state.services(request).push_devices.remove(device_id):
        raise HTTPException(status_code=404, detail=_NO_DEVICE)
    return Response(status_code=204)


@router.post("/devices/{device_id}/test", responses=refusals({404: _NO_DEVICE}))
def send_test(request: Request, device_id: str) -> PushDelivery:
    """Send **Notifications are on** to that device alone, with the needs-you count as its
    badge. A device the push service reports gone is removed."""
    device = _found(request, device_id)
    now = datetime.now(UTC)
    needs_you = len(receipts.waiting_on_seller(app_state.workspace(request), now=now))
    delivery = deliver(
        app_state.services(request).push_devices,
        app_state.services(request).push_sender,
        device,
        turned_on(needs_you),
        now=now,
    )
    return from_object(PushDelivery, delivery)


@router.post(
    "/devices/{device_id}/sample/{kind}",
    responses=refusals({404: f"{_NO_DEVICE}, or this server isn't a buyer simulator"}),
)
def send_sample(request: Request, device_id: str, kind: SampleKind) -> PushDelivery:
    """The simulator's sample buttons: one made-up push of that kind to that device alone, to
    see how it looks. Only a buyer simulator sends them, so the seller's real devices never
    get a made-up order."""
    simulator = app_state.services(request).simulator
    if simulator is None:
        raise HTTPException(status_code=404, detail="This server isn't a buyer simulator.")
    device = _found(request, device_id)
    images = sync_state(app_state.workspace(request)).listing_images
    now = datetime.now(UTC)
    services = app_state.services(request)
    image = next(iter(images.values()), None)
    push = sample_push(kind, image=image, now=now, etsy_url=simulator.base_url)
    delivery = deliver(services.push_devices, services.push_sender, device, push, now=now)
    return from_object(PushDelivery, delivery)
