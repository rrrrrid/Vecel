"""
Cluster Safety, Proxy Pool & Ban Quarantine Engine for Free Fire Guild Glory Suite.
Shared by app.py and main.py. Reads cluster & proxy configuration from bot_config.json.
"""

from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import inspect
import ipaddress
import json
import os
import ssl
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import aiohttp
import httpx

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BASE_DIR)
BOT_CONFIG_PATH = os.path.join(ROOT_DIR, "bot_config.json")

CLUSTER_PRESETS: Dict[str, Dict[str, Any]] = {
    "ultra_safe": {
        "profile": "ultra_safe",
        "cooldownMinSec": 25.0,
        "cooldownMaxSec": 45.0,
        "sessionsBeforeRest": 5,
        "restMinSec": 150.0,
        "restMaxSec": 260.0,
        "squadStaggerSec": 3.5,
        "consecFailQuarantine": 3,
        "quarantineCooldownMin": 30,
    },
    "balanced": {
        "profile": "balanced",
        "cooldownMinSec": 16.0,
        "cooldownMaxSec": 28.0,
        "sessionsBeforeRest": 7,
        "restMinSec": 100.0,
        "restMaxSec": 175.0,
        "squadStaggerSec": 2.5,
        "consecFailQuarantine": 4,
        "quarantineCooldownMin": 25,
    },
    "high_yield": {
        "profile": "high_yield",
        "cooldownMinSec": 10.0,
        "cooldownMaxSec": 18.0,
        "sessionsBeforeRest": 10,
        "restMinSec": 60.0,
        "restMaxSec": 105.0,
        "squadStaggerSec": 1.5,
        "consecFailQuarantine": 4,
        "quarantineCooldownMin": 20,
    },
}

DEFAULT_CLUSTER_CFG: Dict[str, Any] = {
    **CLUSTER_PRESETS["ultra_safe"],
    "autoReplaceBanned": False,
    "proxyRotationMode": "per_squad",
}

_CONFIG_CACHE: Dict[str, Any] = {"mtime": None, "data": None}
_WARNED_SOCKS_MISSING = False


def _clamp(val: Any, fallback: float, lo: float, hi: float) -> float:
    try:
        num = float(val)
        if num != num:  # NaN
            return fallback
        return max(lo, min(hi, num))
    except Exception:
        return fallback


def is_valid_public_proxy_url(raw: str) -> Tuple[bool, Optional[str], str]:
    """Validate proxy URL and block private/loopback/metadata SSRF hosts."""
    s = str(raw or "").strip()
    if not s:
        return False, None, "Empty proxy URL"
    try:
        parsed = urlparse(s)
    except Exception:
        return False, None, "Malformed proxy URL"

    scheme = (parsed.scheme or "").lower()
    if scheme == "socks5h":
        scheme = "socks5"
    if scheme not in ("http", "https", "socks5"):
        return False, None, "Unsupported proxy protocol"

    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False, None, "Missing proxy host"
    if host in ("localhost", "ip6-localhost") or host.endswith((".local", ".internal", ".localhost")):
        return False, None, "Loopback/local host disallowed"

    try:
        ip_obj = ipaddress.ip_address(host)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_reserved
            or ip_obj.is_multicast
            or ip_obj.is_unspecified
        ):
            return False, None, "Private/reserved IP disallowed"
    except ValueError:
        pass

    try:
        port = parsed.port
        if not port or port < 1 or port > 65535:
            return False, None, "Invalid port"
    except Exception:
        return False, None, "Invalid port"

    auth = ""
    if parsed.username:
        auth = parsed.username
        if parsed.password:
            auth += f":{parsed.password}"
        auth += "@"
    host_fmt = f"[{host}]" if ":" in host else host
    normalized = f"{scheme}://{auth}{host_fmt}:{port}"
    return True, normalized, ""


def mask_proxy_url(raw: str) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    try:
        parsed = urlparse(s)
        auth = ""
        if parsed.username:
            auth = f"{parsed.username}{':****' if parsed.password else ''}@"
        port = f":{parsed.port}" if parsed.port else ""
        return f"{parsed.scheme}://{auth}{parsed.hostname}{port}"
    except Exception:
        return "invalid-proxy"


def normalize_cluster_config(raw: Any) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raw = {}
    profile = str(raw.get("profile", "ultra_safe")).strip().lower()
    if profile not in CLUSTER_PRESETS:
        profile = "ultra_safe"
    base = CLUSTER_PRESETS[profile]

    cmin = round(_clamp(raw.get("cooldownMinSec"), base["cooldownMinSec"], 5, 120))
    cmax = max(cmin, round(_clamp(raw.get("cooldownMaxSec"), base["cooldownMaxSec"], 5, 180)))
    sess = round(_clamp(raw.get("sessionsBeforeRest"), base["sessionsBeforeRest"], 2, 30))
    rmin = round(_clamp(raw.get("restMinSec"), base["restMinSec"], 30, 900))
    rmax = max(rmin, round(_clamp(raw.get("restMaxSec"), base["restMaxSec"], 30, 1200)))
    stagger = round(_clamp(raw.get("squadStaggerSec"), base["squadStaggerSec"], 0.5, 20.0), 1)
    qfail = round(_clamp(raw.get("consecFailQuarantine"), base["consecFailQuarantine"], 2, 15))
    qcool = round(_clamp(raw.get("quarantineCooldownMin"), base["quarantineCooldownMin"], 5, 240))
    rot = str(raw.get("proxyRotationMode", "per_squad")).strip().lower()
    if rot not in ("per_squad", "per_account", "round_robin"):
        rot = "per_squad"

    return {
        "profile": profile,
        "cooldownMinSec": float(cmin),
        "cooldownMaxSec": float(cmax),
        "sessionsBeforeRest": int(sess),
        "restMinSec": float(rmin),
        "restMaxSec": float(rmax),
        "squadStaggerSec": float(stagger),
        "consecFailQuarantine": int(qfail),
        "quarantineCooldownMin": int(qcool),
        "autoReplaceBanned": bool(raw.get("autoReplaceBanned", False)),
        "proxyRotationMode": rot,
    }


def _read_config_file() -> Dict[str, Any]:
    try:
        if os.path.exists(BOT_CONFIG_PATH):
            mtime = os.path.getmtime(BOT_CONFIG_PATH)
            if _CONFIG_CACHE["mtime"] == mtime and _CONFIG_CACHE["data"] is not None:
                return _CONFIG_CACHE["data"]
            with open(BOT_CONFIG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f) or {}
            _CONFIG_CACHE["mtime"] = mtime
            _CONFIG_CACHE["data"] = data
            return data
    except Exception:
        pass
    return {}


def load_runtime_cluster_config() -> Dict[str, Any]:
    raw = _read_config_file()
    cluster = normalize_cluster_config(raw.get("cluster"))
    raw_proxies = raw.get("proxies") if isinstance(raw.get("proxies"), list) else []
    valid_proxies: List[Dict[str, Any]] = []
    seen = set()
    for idx, item in enumerate(raw_proxies):
        if not isinstance(item, dict):
            continue
        if item.get("enabled", True) is False:
            continue
        ok, norm, _ = is_valid_public_proxy_url(str(item.get("url", "")))
        if ok and norm and norm not in seen:
            seen.add(norm)
            valid_proxies.append({
                "id": str(item.get("id") or f"px_{idx+1}"),
                "url": norm,
                "label": str(item.get("label") or f"Proxy-{len(valid_proxies)+1}"),
                "region": str(item.get("region") or "BD").upper(),
            })
    cluster["proxies"] = valid_proxies
    cluster["guild_id"] = str(raw.get("guild_id") or "").strip()
    cluster["region"] = str(raw.get("region") or "BD").upper().strip()
    return cluster


class ProxyPool:
    def __init__(self) -> None:
        self._rr_index = 0
        self._account_squad_map: Dict[str, int] = {}

    def register_squad(self, uid: str, squad_idx: int) -> None:
        self._account_squad_map[str(uid)] = max(0, int(squad_idx))

    def get_proxy_for_bot(self, uid: str, squad_idx: Optional[int] = None) -> Optional[str]:
        cfg = load_runtime_cluster_config()
        proxies = cfg.get("proxies") or []
        if not proxies:
            return None
        mode = cfg.get("proxyRotationMode", "per_squad")
        u_str = str(uid or "0")

        if mode == "round_robin":
            idx = self._rr_index % len(proxies)
            self._rr_index += 1
            return proxies[idx]["url"]

        if mode == "per_account":
            digest = hashlib.sha256(u_str.encode("utf-8")).digest()
            idx = int.from_bytes(digest[:4], "big") % len(proxies)
            return proxies[idx]["url"]

        # Default: per_squad
        if squad_idx is None:
            squad_idx = self._account_squad_map.get(u_str)
        if squad_idx is None:
            digest = hashlib.sha256(u_str.encode("utf-8")).digest()
            idx = int.from_bytes(digest[:4], "big") % len(proxies)
        else:
            idx = max(0, int(squad_idx)) % len(proxies)
        return proxies[idx]["url"]


proxy_pool = ProxyPool()


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _warn_socks_once(lib_hint: str) -> None:
    global _WARNED_SOCKS_MISSING
    if not _WARNED_SOCKS_MISSING:
        _WARNED_SOCKS_MISSING = True
        print(f"[PROXY WARNING] SOCKS5 proxy configured but {lib_hint} is not installed; falling back to direct connection. Run pip install httpx[socks] aiohttp-socks.")


def create_httpx_client(proxy_url: Optional[str] = None, timeout: float = 15.0,
                        limits: Optional[httpx.Limits] = None) -> httpx.AsyncClient:
    kwargs: Dict[str, Any] = {"verify": False, "timeout": timeout}
    if limits is not None:
        kwargs["limits"] = limits
    if proxy_url:
        if proxy_url.startswith("socks") and not _has_module("socksio"):
            _warn_socks_once("socksio")
        else:
            sig = inspect.signature(httpx.AsyncClient.__init__)
            if "proxy" in sig.parameters:
                kwargs["proxy"] = proxy_url
            elif "proxies" in sig.parameters:
                kwargs["proxies"] = proxy_url
    try:
        return httpx.AsyncClient(**kwargs)
    except Exception as e:
        print(f"[PROXY WARNING] httpx proxy fallback ({mask_proxy_url(proxy_url or '')}): {e}")
        kwargs.pop("proxy", None)
        kwargs.pop("proxies", None)
        return httpx.AsyncClient(**kwargs)


@contextlib.asynccontextmanager
async def open_aiohttp_session(proxy_url: Optional[str] = None, timeout_sec: float = 18.0,
                               threaded_dns: bool = False):
    timeout = aiohttp.ClientTimeout(total=timeout_sec)
    connector = None
    effective_http_proxy = None

    if proxy_url:
        if proxy_url.startswith("socks"):
            if _has_module("aiohttp_socks"):
                from aiohttp_socks import ProxyConnector  # type: ignore
                connector = ProxyConnector.from_url(proxy_url)
            else:
                _warn_socks_once("aiohttp-socks")
        else:
            effective_http_proxy = proxy_url

    if connector is None and threaded_dns:
        connector = aiohttp.TCPConnector(resolver=aiohttp.ThreadedResolver())

    session = aiohttp.ClientSession(connector=connector, timeout=timeout)
    try:
        yield session, effective_http_proxy
    finally:
        await session.close()


async def aiohttp_post_with_proxy(url: str, headers: dict, data: Any,
                                  proxy_url: Optional[str] = None,
                                  ssl_ctx: Any = None,
                                  timeout_sec: float = 18.0,
                                  threaded_dns: bool = False) -> Tuple[int, bytes]:
    if ssl_ctx is None:
        ssl_ctx = ssl.create_default_context()
        ssl_ctx.check_hostname = False
        ssl_ctx.verify_mode = ssl.CERT_NONE

    async with open_aiohttp_session(proxy_url=proxy_url, timeout_sec=timeout_sec,
                                    threaded_dns=threaded_dns) as (sess, http_proxy):
        post_kwargs: Dict[str, Any] = {"headers": headers, "data": data, "ssl": ssl_ctx}
        if http_proxy:
            post_kwargs["proxy"] = http_proxy
        async with sess.post(url, **post_kwargs) as resp:
            body = await resp.read()
            return resp.status, body


class QuarantineTracker:
    """Tracks consecutive login/auth failures and isolates banned or failing bots cleanly."""

    def __init__(self) -> None:
        self._records: Dict[str, Dict[str, Any]] = {}

    @staticmethod
    def is_fatal_auth_signal(msg: str) -> bool:
        low = str(msg or "").lower()
        return any(
            kw in low
            for kw in (
                "ban",
                "suspend",
                "blocked",
                "forbidden",
                "protection bypass",
                "invalid uid",
                "invalid password",
                "auth failed",
            )
        )

    def record_success(self, uid: str) -> None:
        u = str(uid)
        self._records.pop(u, None)

    def record_failure(self, uid: str, reason: str = "", fatal: bool = False) -> Tuple[bool, int]:
        """Returns (newly_quarantined, failure_count)."""
        cfg = load_runtime_cluster_config()
        limit = int(cfg.get("consecFailQuarantine", 3))
        cooldown_min = int(cfg.get("quarantineCooldownMin", 30))
        u = str(uid)
        rec = self._records.setdefault(u, {
            "uid": u,
            "failures": 0,
            "reason": "",
            "quarantined_until": 0.0,
            "last_fail_at": 0.0,
        })
        rec["failures"] = int(rec.get("failures", 0)) + (2 if fatal else 1)
        rec["reason"] = str(reason or "Login/Auth failed")[:140]
        rec["last_fail_at"] = time.time()

        if rec["failures"] >= limit:
            rec["quarantined_until"] = time.time() + (cooldown_min * 60.0)
            return True, rec["failures"]
        return False, rec["failures"]

    def is_quarantined(self, uid: str) -> Tuple[bool, int]:
        u = str(uid)
        rec = self._records.get(u)
        if not rec:
            return False, 0
        until = float(rec.get("quarantined_until", 0.0))
        remaining = int(until - time.time())
        if remaining > 0:
            return True, remaining
        if until > 0:
            # Cooldown expired -> allow clean retry once
            rec["quarantined_until"] = 0.0
            rec["failures"] = 0
        return False, 0

    def release(self, uid: str) -> None:
        self._records.pop(str(uid), None)

    def reset_all(self) -> int:
        cnt = len(self._records)
        self._records.clear()
        return cnt

    def snapshot(self) -> Dict[str, Any]:
        now = time.time()
        items = []
        active_count = 0
        for u, rec in self._records.items():
            rem = max(0, int(float(rec.get("quarantined_until", 0.0)) - now))
            is_q = rem > 0
            if is_q:
                active_count += 1
            items.append({
                "uid": u,
                "failures": int(rec.get("failures", 0)),
                "reason": rec.get("reason", ""),
                "quarantined": is_q,
                "remaining_sec": rem,
            })
        return {"quarantined_count": active_count, "tracked": items}


quarantine_tracker = QuarantineTracker()
