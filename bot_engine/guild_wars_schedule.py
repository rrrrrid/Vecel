# -*- coding: utf-8 -*-
"""
Pure Guild Wars weekly scheduler helper shared by app.py and main.py.
Uses the exact same Sun=0..Sat=6 convention and Asia/Dhaka (UTC+6) timezone
evaluation as src/utils/guildWarsSchedule.ts.
"""
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

try:
    from zoneinfo import ZoneInfo  # Python 3.9+
except Exception:
    ZoneInfo = None  # type: ignore

DEFAULT_GUILD_WARS_CONFIG: Dict[str, Any] = {
    "enabled": True,
    "gamePlaylist": "auto_glory",  # "auto_glory" | "lone_wolf" | "clash_squad" | "br_squad"
    "days": [3, 5, 6],  # 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
    "startTime": "00:00",
    "endTime": "23:59",
    "timezone": "Asia/Dhaka",
    "overrideMode": "auto",  # "auto" | "guild_wars" | "normal"
    "autoJoinGuild": True,
    "gwLobbyCode": 123,
    "gwStartCode": 410,
    "gwModeId": 1,
    "gwMapId": 1,
    "gwCustomStartHex": "",
}

_TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})$")
_HEX_RE = re.compile(r"^[0-9a-f]+$")

_DEFAULT_CONFIG_PATH = os.path.abspath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bot_config.json")
)

_MODE_CACHE: Dict[str, Any] = {
    "checked_at": 0.0,
    "mtime": None,
    "result": None,
}


def _sanitize_time(val: Any, fallback: str) -> str:
    if not isinstance(val, str):
        return fallback
    m = _TIME_RE.match(val.strip())
    if not m:
        return fallback
    hh, mm = int(m.group(1)), int(m.group(2))
    if hh < 0 or hh > 23 or mm < 0 or mm > 59:
        return fallback
    return f"{hh:02d}:{mm:02d}"


def _sanitize_int(val: Any, fallback: int, min_v: int = 1, max_v: int = 999999) -> int:
    try:
        num = int(val)
    except Exception:
        return fallback
    if num < min_v or num > max_v:
        return fallback
    return num


def _sanitize_hex(val: Any) -> str:
    if not isinstance(val, str):
        return ""
    cleaned = re.sub(r"[\s:\-]+", "", val).lower()
    if not cleaned or len(cleaned) % 2 != 0 or not _HEX_RE.match(cleaned):
        return ""
    return cleaned


def normalize_guild_wars_config(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    override = src.get("overrideMode", "auto")
    if override not in ("auto", "guild_wars", "normal"):
        override = "auto"

    playlist = src.get("gamePlaylist", DEFAULT_GUILD_WARS_CONFIG["gamePlaylist"])
    if playlist not in ("auto_glory", "lone_wolf", "clash_squad", "br_normal", "br_ranked", "br_squad"):
        playlist = DEFAULT_GUILD_WARS_CONFIG["gamePlaylist"]

    if isinstance(src.get("days"), list):
        days_set = set()
        for d in src["days"]:
            try:
                di = int(d)
                if 0 <= di <= 6:
                    days_set.add(di)
            except Exception:
                continue
        days = sorted(days_set)
    else:
        days = list(DEFAULT_GUILD_WARS_CONFIG["days"])

    tz_name = src.get("timezone")
    if not isinstance(tz_name, str) or not tz_name.strip():
        tz_name = DEFAULT_GUILD_WARS_CONFIG["timezone"]
    else:
        tz_name = tz_name.strip()

    return {
        "enabled": bool(src["enabled"]) if "enabled" in src else DEFAULT_GUILD_WARS_CONFIG["enabled"],
        "gamePlaylist": playlist,
        "days": days,
        "startTime": _sanitize_time(src.get("startTime"), DEFAULT_GUILD_WARS_CONFIG["startTime"]),
        "endTime": _sanitize_time(src.get("endTime"), DEFAULT_GUILD_WARS_CONFIG["endTime"]),
        "timezone": tz_name,
        "overrideMode": override,
        "autoJoinGuild": (
            bool(src["autoJoinGuild"])
            if "autoJoinGuild" in src
            else DEFAULT_GUILD_WARS_CONFIG["autoJoinGuild"]
        ),
        "gwLobbyCode": _sanitize_int(src.get("gwLobbyCode"), DEFAULT_GUILD_WARS_CONFIG["gwLobbyCode"]),
        "gwStartCode": _sanitize_int(src.get("gwStartCode"), DEFAULT_GUILD_WARS_CONFIG["gwStartCode"]),
        "gwModeId": _sanitize_int(src.get("gwModeId"), DEFAULT_GUILD_WARS_CONFIG["gwModeId"], 1, 9999),
        "gwMapId": _sanitize_int(src.get("gwMapId"), DEFAULT_GUILD_WARS_CONFIG["gwMapId"], 1, 9999),
        "gwCustomStartHex": _sanitize_hex(src.get("gwCustomStartHex")),
    }


def resolve_playlist_for_level(
    game_playlist: str,
    account_level: int = 1,
) -> Dict[str, Any]:
    try:
        lvl = max(1, int(account_level or 1))
    except Exception:
        lvl = 1

    if game_playlist == "clash_squad":
        return {
            "resolved_playlist": "clash_squad",
            "mode_id": 15,
            "map_id": 1,
            "is_solo_fast_mode": True,
            "mode_banner": "CLASH-SQUAD-15",
        }
    if game_playlist == "lone_wolf":
        return {
            "resolved_playlist": "lone_wolf",
            "mode_id": 43,
            "map_id": 1,
            "is_solo_fast_mode": True,
            "mode_banner": "LONE-WOLF-43",
        }
    if game_playlist == "auto_glory":
        if lvl >= 3:
            return {
                "resolved_playlist": "lone_wolf",
                "mode_id": 43,
                "map_id": 1,
                "is_solo_fast_mode": True,
                "mode_banner": "AUTO-LW-43",
            }
        return {
            "resolved_playlist": "clash_squad",
            "mode_id": 15,
            "map_id": 1,
            "is_solo_fast_mode": True,
            "mode_banner": "AUTO-CS-15",
        }
    if game_playlist == "br_normal":
        return {
            "resolved_playlist": "br_normal",
            "mode_id": 1,
            "map_id": 1,
            "is_solo_fast_mode": False,
            "mode_banner": "BR-CLASSIC",
        }
    if game_playlist == "br_ranked":
        return {
            "resolved_playlist": "br_ranked",
            "mode_id": None,
            "map_id": None,
            "is_solo_fast_mode": False,
            "mode_banner": "BR-RANKED",
        }
    return {
        "resolved_playlist": "br_squad",
        "mode_id": None,
        "map_id": None,
        "is_solo_fast_mode": False,
        "mode_banner": None,
    }


def _now_in_timezone(tz_name: str, now_dt: Optional[datetime] = None) -> datetime:
    base = now_dt if now_dt is not None else datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    if ZoneInfo is not None:
        try:
            return base.astimezone(ZoneInfo(tz_name))
        except Exception:
            pass
    # Safe UTC+6 fallback for Asia/Dhaka
    return base.astimezone(timezone(timedelta(hours=6)))


def evaluate_guild_wars_schedule(
    raw_config: Optional[Dict[str, Any]] = None,
    now_dt: Optional[datetime] = None,
    account_level: int = 1,
) -> Dict[str, Any]:
    cfg = normalize_guild_wars_config(raw_config)
    local_dt = _now_in_timezone(cfg["timezone"], now_dt)
    # isoweekday(): Mon=1..Sat=6, Sun=7 -> % 7 yields Sun=0, Mon=1..Sat=6
    day_index = local_dt.isoweekday() % 7
    prev_day = (day_index + 6) % 7
    minute_of_day = local_dt.hour * 60 + local_dt.minute

    sh, sm = (int(x) for x in cfg["startTime"].split(":"))
    eh, em = (int(x) for x in cfg["endTime"].split(":"))
    start_min = sh * 60 + sm
    end_min = eh * 60 + em

    scheduled_days = set(cfg["days"])
    within_window = False
    if scheduled_days:
        if start_min <= end_min:
            within_window = (day_index in scheduled_days) and (start_min <= minute_of_day <= end_min)
        else:
            within_window = (
                (day_index in scheduled_days and minute_of_day >= start_min)
                or (prev_day in scheduled_days and minute_of_day <= end_min)
            )

    override = cfg["overrideMode"]
    active_mode = "normal"
    reason = "outside_schedule"
    if cfg["gamePlaylist"] == "br_normal":
        active_mode = "normal"
        reason = "override_normal"
    elif cfg["gamePlaylist"] == "br_ranked":
        active_mode = "guild_wars"
        reason = "override_guild_wars"
    elif override == "guild_wars":
        active_mode = "guild_wars"
        reason = "override_guild_wars"
    elif override == "normal":
        active_mode = "normal"
        reason = "override_normal"
    elif not cfg["enabled"]:
        active_mode = "normal"
        reason = "disabled"
    elif within_window:
        active_mode = "guild_wars"
        reason = "scheduled_day_active"

    is_gw = active_mode == "guild_wars"
    playlist_res = resolve_playlist_for_level(cfg["gamePlaylist"], account_level=account_level)
    is_solo_fast = bool(playlist_res["is_solo_fast_mode"])
    eff_mode_id = playlist_res["mode_id"] if is_solo_fast else (cfg["gwModeId"] if is_gw else 1)
    eff_map_id = playlist_res["map_id"] if is_solo_fast else (cfg["gwMapId"] if is_gw else 1)
    banner = playlist_res["mode_banner"] or ("GUILD-WARS" if is_gw else "NORMAL-BR")

    return {
        "active_mode": active_mode,
        "game_playlist": cfg["gamePlaylist"],
        "resolved_playlist": playlist_res["resolved_playlist"],
        "is_solo_fast_mode": is_solo_fast,
        "mode_banner": banner,
        "is_guild_wars": is_gw,
        "reason": reason,
        "day_index": day_index,
        "time_str": local_dt.strftime("%H:%M"),
        "lobby_code": cfg["gwLobbyCode"] if is_gw else 123,
        "start_code": cfg["gwStartCode"] if is_gw else 410,
        "mode_id": eff_mode_id,
        "map_id": eff_map_id,
        "custom_start_hex": cfg["gwCustomStartHex"] if (is_gw and not is_solo_fast) else "",
        "auto_join_guild": cfg["autoJoinGuild"],
        "config": cfg,
    }


def load_runtime_match_mode(
    config_path: Optional[str] = None,
    cache_ttl: float = 3.0,
    now_dt: Optional[datetime] = None,
    account_level: int = 1,
) -> Dict[str, Any]:
    path = config_path or _DEFAULT_CONFIG_PATH
    if not os.path.exists(path):
        fallback_local = os.path.abspath("bot_config.json")
        if os.path.exists(fallback_local):
            path = fallback_local

    now_ts = time.time()
    try:
        mtime = os.path.getmtime(path) if os.path.exists(path) else None
    except Exception:
        mtime = None

    # Use cache only when now_dt isn't explicitly overridden (so deterministic unit tests never hit cache)
    if (
        now_dt is None
        and _MODE_CACHE["result"] is not None
        and _MODE_CACHE["mtime"] == mtime
        and (now_ts - _MODE_CACHE["checked_at"]) < cache_ttl
    ):
        cached = _MODE_CACHE["result"]
        evaluated = evaluate_guild_wars_schedule(
            cached.get("config"),
            now_dt=None,
            account_level=account_level,
        )
        evaluated["guild_id"] = cached.get("guild_id", "")
        return evaluated

    raw_gw: Optional[Dict[str, Any]] = None
    guild_id = ""
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                full_cfg = json.load(f) or {}
            if isinstance(full_cfg, dict):
                guild_id = str(full_cfg.get("guild_id") or "").strip()
                if isinstance(full_cfg.get("guild_wars"), dict):
                    raw_gw = full_cfg["guild_wars"]
        except Exception:
            raw_gw = None

    evaluated = evaluate_guild_wars_schedule(raw_gw, now_dt=now_dt, account_level=account_level)
    evaluated["guild_id"] = guild_id
    if now_dt is None:
        _MODE_CACHE["checked_at"] = now_ts
        _MODE_CACHE["mtime"] = mtime
        _MODE_CACHE["result"] = evaluated
    return evaluated
