"""Weekly access windows in service time. Monday=0, Sunday=6."""
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from modules.auth import require_admin
from modules.time_settings import service_local_time
from modules.instance_store import INSTANCE_DIR, atomic_json, get_instance_path, instance_lock

router = APIRouter(prefix="/instances", tags=["instance-rules"])
CLOCK = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


class Window(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(default_factory=lambda: uuid4().hex, pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    days: list[int] = Field(min_length=1, max_length=7)
    time: str = Field(pattern=CLOCK)
    end_time: str = Field(pattern=CLOCK)

    @field_validator("days")
    @classmethod
    def validate_days(cls, days):
        if any(day < 0 or day > 6 for day in days) or len(set(days)) != len(days):
            raise ValueError("요일을 확인하세요.")
        return sorted(days)

    def includes(self, day, clock):
        if self.time == self.end_time:
            return day in self.days
        if self.time < self.end_time:
            return day in self.days and self.time <= clock < self.end_time
        return ((day in self.days and clock >= self.time)
                or ((day - 1) % 7 in self.days and clock < self.end_time))


class Rules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    limited: bool = False
    windows: list[Window] = Field(default_factory=list, max_length=1000)
    idle_minutes: int | None = Field(default=None, ge=1, le=1440, strict=True)

    @model_validator(mode="after")
    def validate_windows(self):
        if len({w.id for w in self.windows}) != len(self.windows):
            raise ValueError("시간대 ID가 중복되었습니다.")
        if any(w.time == w.end_time != "00:00" for w in self.windows):
            raise ValueError("하루 종일 허용하려면 00:00–00:00을 선택하세요.")
        return self


def migrate(legacy):
    # Convert old blocked intervals to their complement, never execute scheduled actions.
    blocked = [Window(days=r["days"], time=r["time"], end_time=r["end_time"])
               for r in legacy if r["kind"] == "restriction" and r.get("enabled", True)]
    if not blocked:
        return Rules()
    edges = sorted({"00:00", "24:00", *(v for w in blocked for v in (w.time, w.end_time))})
    intervals = {}
    for day in range(7):
        start = None
        for clock in edges:
            allowed = clock != "24:00" and not any(w.includes(day, clock) for w in blocked)
            if allowed and start is None:
                start = clock
            if not allowed and start is not None:
                end = "00:00" if clock == "24:00" else clock
                intervals.setdefault((start, end), []).append(day)
                start = None
    return Rules(limited=True, windows=[Window(id=f"legacy-{i}", days=days, time=a, end_time=b)
                                       for i, ((a, b), days) in enumerate(intervals.items())])


def load_rules(path):
    file = path / "rules.json"
    if not file.exists():
        return Rules()
    saved = json.loads(file.read_text(encoding="utf-8"))
    saved.pop("timezone", None)
    if "rules" in saved:
        return migrate(saved["rules"])
    return Rules.model_validate(saved)


def local_time(config, now):
    return service_local_time(now)


def restricted(config, now):
    if not config.limited:
        return False
    local = service_local_time(now)
    clock = local.strftime("%H:%M")
    return not any(w.includes(local.weekday(), clock) for w in config.windows)


def closing_soon(config, now):
    if not config.limited or restricted(config, now):
        return None
    current = now.astimezone(timezone.utc).replace(second=0, microsecond=0)
    for minutes in range(1, 11):
        end = current + timedelta(minutes=minutes)
        if restricted(config, end):
            return minutes, end
    return None


def is_start_restricted(path, now=None):
    return restricted(load_rules(path), now or datetime.now(timezone.utc))


class WakeTarget(BaseModel):
    instance_id: str | None = Field(max_length=128)


def selected():
    file = INSTANCE_DIR / ".wake-target.json"
    return WakeTarget.model_validate_json(file.read_bytes()).instance_id if file.exists() else None


@router.get("/automation/wake-target", dependencies=[Depends(require_admin)])
async def get_target():
    from modules.automation import manager
    return manager.describe(selected())


@router.put("/automation/wake-target", dependencies=[Depends(require_admin)])
async def put_target(target: WakeTarget):
    from modules.automation import manager
    if target.instance_id is not None:
        path = get_instance_path(target.instance_id)
        if path.name != target.instance_id or path.name.startswith("."):
            raise HTTPException(422, "서버를 다시 선택하세요.")
        manager.check_port(path)
    atomic_json(INSTANCE_DIR / ".wake-target.json", target.model_dump())
    await manager.refresh()
    return manager.describe(selected())


@router.get("/{instance_id}/rules")
async def get_rules(instance_id: str):
    return load_rules(get_instance_path(instance_id)).model_dump()


@router.put("/{instance_id}/rules", dependencies=[Depends(require_admin)])
async def put_rules(instance_id: str, config: Rules):
    from modules.automation import manager
    path = get_instance_path(instance_id)
    with instance_lock(path):
        atomic_json(path / "rules.json", config.model_dump())
    await manager.refresh()
    return config.model_dump()
