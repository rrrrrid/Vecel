# -*- coding: utf-8 -*-
"""
Persistent Telemetry & Profile Extractor for Free Fire Glory Bot Engine.
- Extracts Level, EXP, and BR Rank Score (ranking_points) from GetPlayerPersonalShow protobufs.
- Persists cumulative matches, gained EXP, level, and rank_score atomically to bot_stats.json
  so dashboard telemetry survives os.execv restarts and bot stop/start cycles.
"""

import json
import os
import threading
import time
from datetime import datetime
from typing import Any, Callable, Dict, Optional

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_STATS_FILE = os.path.join(BASE_DIR, "bot_stats.json")


def _safe_int(value: Any, default: Optional[int] = None) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return default
        try:
            return int(float(s))
        except Exception:
            return default
    return default


def _unwrap_pb_dict(d: Any) -> Dict[Any, Any]:
    if not isinstance(d, dict):
        return {}
    out: Dict[Any, Any] = {}
    for k, v in d.items():
        key = int(k) if isinstance(k, str) and k.isdigit() else k
        if isinstance(v, dict) and "data" in v and ("wire_type" in v or len(v) <= 2):
            inner = v["data"]
            if isinstance(inner, dict):
                out[key] = _unwrap_pb_dict(inner)
            else:
                out[key] = inner
        elif isinstance(v, dict):
            out[key] = _unwrap_pb_dict(v)
        else:
            out[key] = v
    return out


def parse_personal_show_profile(
    raw_bytes: bytes,
    decode_protobuf_2_fn: Callable[[bytes], Any],
    decode_protobuf_dict_fn: Optional[Callable[[bytes], Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Safely parses GetPlayerPersonalShow protobuf response across common byte offsets.
    Extracts AccountInfoBasic (field 1):
      - 3: nickname
      - 5: region
      - 6: level
      - 7: exp
      - 11: br_rank_id
      - 14: rank_score (ranking_points)
      - 21: likes
      - 32: cs_rank_id
      - 33: cs_rank_score
    And ClanBasicInfo (field 6) if present.
    """
    if not raw_bytes or not isinstance(raw_bytes, (bytes, bytearray)):
        return None

    best_root: Optional[Dict[Any, Any]] = None
    best_basic: Optional[Dict[Any, Any]] = None

    for off in (0, 64, 48, 32, 80, 16):
        if off >= len(raw_bytes):
            continue
        slice_bytes = raw_bytes[off:]
        candidates = []

        try:
            dec2 = decode_protobuf_2_fn(slice_bytes)
            if isinstance(dec2, dict) and dec2:
                candidates.append(_unwrap_pb_dict(dec2))
        except Exception:
            pass

        if decode_protobuf_dict_fn is not None:
            try:
                decd = decode_protobuf_dict_fn(slice_bytes)
                if isinstance(decd, dict) and decd:
                    candidates.append(_unwrap_pb_dict(decd))
            except Exception:
                pass

        for root in candidates:
            basic = root.get(1)
            if not isinstance(basic, dict):
                # Fallback if decoded flat without outer wrapper
                if any(k in root for k in (3, 6, 7, 14)):
                    basic = root
                else:
                    continue
            has_core = any(k in basic for k in (3, 6, 7, 11, 14))
            if has_core:
                best_root = root
                best_basic = basic
                break
        if best_basic is not None:
            break

    if best_basic is None:
        return None

    nickname = best_basic.get(3)
    nickname = str(nickname).strip() if isinstance(nickname, str) and nickname.strip() else None
    region = best_basic.get(5)
    region = str(region).strip().upper() if isinstance(region, str) and region.strip() else None

    level = _safe_int(best_basic.get(6), None)
    exp = _safe_int(best_basic.get(7), None)
    br_rank_id = _safe_int(best_basic.get(11), None)
    rank_score = _safe_int(best_basic.get(14), None)
    likes = _safe_int(best_basic.get(21), None)
    cs_rank_id = _safe_int(best_basic.get(32), None)
    cs_rank_score = _safe_int(best_basic.get(33), None)

    # Sanity bounds for Free Fire rank_score & level
    if level is not None and (level < 0 or level > 200):
        level = None
    if exp is not None and exp < 0:
        exp = None
    if rank_score is not None and (rank_score < 0 or rank_score > 1_000_000):
        rank_score = None

    clan_info = best_root.get(6) if isinstance(best_root, dict) else None
    clan_id = None
    clan_name = None
    if isinstance(clan_info, dict):
        cid = _safe_int(clan_info.get(1), None)
        if cid and cid > 0:
            clan_id = str(cid)
        cname = clan_info.get(2)
        if isinstance(cname, str) and cname.strip():
            clan_name = cname.strip()

    if level is None and exp is None and rank_score is None and nickname is None:
        return None

    return {
        "nickname": nickname,
        "region": region,
        "level": level,
        "exp": exp,
        "br_rank_id": br_rank_id,
        "rank_score": rank_score,
        "likes": likes,
        "cs_rank_id": cs_rank_id,
        "cs_rank_score": cs_rank_score,
        "clan_id": clan_id,
        "clan_name": clan_name,
    }


class PersistentStatsStore:
    def __init__(self, stats_file: str = DEFAULT_STATS_FILE):
        self.stats_file = stats_file
        self._lock = threading.RLock()

    def _empty_state(self) -> Dict[str, Any]:
        return {
            "total_matches": 0,
            "total_matches_started": 0,
            "total_gained_exp": 0,
            "updated_at": datetime.now().isoformat(),
            "accounts": {},
        }

    def load(self) -> Dict[str, Any]:
        with self._lock:
            if not os.path.exists(self.stats_file):
                return self._empty_state()
            try:
                with open(self.stats_file, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                if not isinstance(raw, dict):
                    return self._empty_state()
                raw.setdefault("total_matches", 0)
                raw.setdefault("total_matches_started", 0)
                raw.setdefault("total_gained_exp", 0)
                if not isinstance(raw.get("accounts"), dict):
                    raw["accounts"] = {}
                return raw
            except Exception:
                return self._empty_state()

    def _save_unlocked(self, data: Dict[str, Any]) -> None:
        data["updated_at"] = datetime.now().isoformat()
        parent = os.path.dirname(self.stats_file)
        if parent:
            os.makedirs(parent, exist_ok=True)
        tmp_path = f"{self.stats_file}.tmp.{os.getpid()}"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        os.replace(tmp_path, self.stats_file)

    def _find_account_key_unlocked(
        self, accounts: Dict[str, Any], uid: str, auth_uid: Optional[str] = None
    ) -> Optional[str]:
        uid_s = str(uid or "").strip()
        auth_s = str(auth_uid or "").strip()
        for cand in (auth_s, uid_s):
            if cand and cand in accounts:
                return cand
        for key, rec in accounts.items():
            if not isinstance(rec, dict):
                continue
            r_uid = str(rec.get("uid", "")).strip()
            r_auth = str(rec.get("auth_uid", "")).strip()
            if uid_s and uid_s in (r_uid, r_auth):
                return key
            if auth_s and auth_s in (r_uid, r_auth):
                return key
        return None

    def get_saved_account(self, uid: str, auth_uid: Optional[str] = None) -> Optional[Dict[str, Any]]:
        with self._lock:
            data = self.load()
            accounts = data["accounts"]
            key = self._find_account_key_unlocked(accounts, uid, auth_uid)
            if key and isinstance(accounts.get(key), dict):
                return dict(accounts[key])
            return None

    def seed_bot_state(self, bot_state: Any) -> Dict[str, Any]:
        with self._lock:
            data = self.load()
            try:
                bot_state.total_matches = max(
                    int(getattr(bot_state, "total_matches", 0) or 0),
                    int(data.get("total_matches", 0) or 0),
                )
                if hasattr(bot_state, "matches_started"):
                    bot_state.matches_started = max(
                        int(getattr(bot_state, "matches_started", 0) or 0),
                        int(data.get("total_matches_started", 0) or 0),
                    )
                if hasattr(bot_state, "total_matches_started"):
                    bot_state.total_matches_started = max(
                        int(getattr(bot_state, "total_matches_started", 0) or 0),
                        int(data.get("total_matches_started", 0) or 0),
                    )
                bot_state.total_exp_gained = max(
                    int(getattr(bot_state, "total_exp_gained", 0) or 0),
                    int(data.get("total_gained_exp", 0) or 0),
                )
                if hasattr(bot_state, "total_gained_exp"):
                    bot_state.total_gained_exp = bot_state.total_exp_gained
            except Exception:
                pass
            return data

    def upsert_account_telemetry(self, entry: Dict[str, Any]) -> Dict[str, Any]:
        uid = str(entry.get("uid") or "").strip()
        auth_uid = str(entry.get("auth_uid") or "").strip() or uid
        if not uid and not auth_uid:
            return {}
        with self._lock:
            data = self.load()
            accounts = data["accounts"]
            existing_key = self._find_account_key_unlocked(accounts, uid, auth_uid)
            canonical_key = auth_uid or uid
            prev = dict(accounts.get(existing_key, {})) if existing_key else {}
            if existing_key and existing_key != canonical_key:
                accounts.pop(existing_key, None)

            new_exp = _safe_int(entry.get("current_exp", entry.get("exp")), 0) or 0
            prev_exp = _safe_int(prev.get("exp"), 0) or 0
            exp = max(new_exp, prev_exp)

            prev_initial = _safe_int(prev.get("initial_exp"), 0) or 0
            entry_initial = _safe_int(entry.get("initial_exp"), 0) or 0
            if prev_initial > 0:
                initial_exp = prev_initial
            elif entry_initial > 0:
                initial_exp = entry_initial
            else:
                initial_exp = exp

            entry_gained = _safe_int(entry.get("gained_exp"), 0) or 0
            prev_gained = _safe_int(prev.get("gained_exp"), 0) or 0
            gained_exp = max(entry_gained, prev_gained, max(0, exp - initial_exp))

            entry_matches = _safe_int(entry.get("matches", entry.get("matches_played")), 0) or 0
            prev_matches = _safe_int(prev.get("matches"), 0) or 0
            matches = max(entry_matches, prev_matches)

            entry_level = _safe_int(entry.get("level"), 1) or 1
            prev_level = _safe_int(prev.get("level"), 1) or 1
            level = max(entry_level, prev_level)

            entry_rank = _safe_int(entry.get("rank_score"), None)
            prev_rank = _safe_int(prev.get("rank_score"), 0) or 0
            rank_score = entry_rank if (entry_rank is not None and entry_rank > 0) else prev_rank

            entry_rank_id = _safe_int(entry.get("br_rank_id"), None)
            prev_rank_id = _safe_int(prev.get("br_rank_id"), 0) or 0
            br_rank_id = entry_rank_id if (entry_rank_id is not None and entry_rank_id > 0) else prev_rank_id

            merged = {
                "uid": uid or prev.get("uid") or canonical_key,
                "auth_uid": auth_uid,
                "nickname": entry.get("nickname") or prev.get("nickname") or f"FFFZ_{canonical_key[-4:]}",
                "region": entry.get("region") or prev.get("region") or "BD",
                "level": level,
                "exp": exp,
                "initial_exp": initial_exp,
                "gained_exp": gained_exp,
                "matches": matches,
                "rank_score": rank_score,
                "br_rank_id": br_rank_id,
                "likes": max(_safe_int(entry.get("likes"), 0) or 0, _safe_int(prev.get("likes"), 0) or 0),
                "last_match_time": entry.get("last_match_time") or prev.get("last_match_time") or "",
                "last_sync_at": entry.get("last_sync_at") or datetime.now().isoformat(),
            }
            accounts[canonical_key] = merged

            sum_matches = sum(_safe_int(a.get("matches"), 0) or 0 for a in accounts.values() if isinstance(a, dict))
            sum_gained = sum(_safe_int(a.get("gained_exp"), 0) or 0 for a in accounts.values() if isinstance(a, dict))
            data["total_matches"] = max(_safe_int(data.get("total_matches"), 0) or 0, sum_matches)
            data["total_gained_exp"] = max(_safe_int(data.get("total_gained_exp"), 0) or 0, sum_gained)

            self._save_unlocked(data)
            return merged

    def sync_account(self, bot_state: Any, uid: str) -> None:
        uid_s = str(uid or "").strip()
        if not uid_s:
            return
        with self._lock:
            acc = bot_state.accounts.get(uid_s)
            if not acc and hasattr(bot_state, "auth_to_game_id"):
                mapped = bot_state.auth_to_game_id.get(uid_s)
                if mapped:
                    acc = bot_state.accounts.get(str(mapped))
            if not acc and hasattr(bot_state, "game_to_auth_id"):
                mapped = bot_state.game_to_auth_id.get(uid_s)
                if mapped:
                    acc = bot_state.accounts.get(str(mapped))
            if not isinstance(acc, dict):
                return

            auth_uid = acc.get("auth_uid")
            if not auth_uid and hasattr(bot_state, "game_to_auth_id"):
                auth_uid = bot_state.game_to_auth_id.get(str(acc.get("uid", uid_s)))
            payload = dict(acc)
            if auth_uid:
                payload["auth_uid"] = str(auth_uid)
            self.upsert_account_telemetry(payload)

            data = self.load()
            data["total_matches"] = max(
                _safe_int(data.get("total_matches"), 0) or 0,
                _safe_int(getattr(bot_state, "total_matches", 0), 0) or 0,
            )
            started_attr = getattr(bot_state, "matches_started", getattr(bot_state, "total_matches_started", 0))
            data["total_matches_started"] = max(
                _safe_int(data.get("total_matches_started"), 0) or 0,
                _safe_int(started_attr, 0) or 0,
            )
            gained_attr = getattr(bot_state, "total_exp_gained", getattr(bot_state, "total_gained_exp", 0))
            data["total_gained_exp"] = max(
                _safe_int(data.get("total_gained_exp"), 0) or 0,
                _safe_int(gained_attr, 0) or 0,
            )
            self._save_unlocked(data)

    def sync_all(self, bot_state: Any) -> None:
        with self._lock:
            for uid in list(getattr(bot_state, "accounts", {}).keys()):
                self.sync_account(bot_state, uid)
            data = self.load()
            data["total_matches"] = max(
                _safe_int(data.get("total_matches"), 0) or 0,
                _safe_int(getattr(bot_state, "total_matches", 0), 0) or 0,
            )
            started_attr = getattr(bot_state, "matches_started", getattr(bot_state, "total_matches_started", 0))
            data["total_matches_started"] = max(
                _safe_int(data.get("total_matches_started"), 0) or 0,
                _safe_int(started_attr, 0) or 0,
            )
            gained_attr = getattr(bot_state, "total_exp_gained", getattr(bot_state, "total_gained_exp", 0))
            data["total_gained_exp"] = max(
                _safe_int(data.get("total_gained_exp"), 0) or 0,
                _safe_int(gained_attr, 0) or 0,
            )
            self._save_unlocked(data)

    def remove_accounts(self, target_uids: list) -> None:
        targets = {str(u).strip() for u in target_uids if str(u).strip()}
        if not targets:
            return
        with self._lock:
            data = self.load()
            accounts = data["accounts"]
            for key in list(accounts.keys()):
                rec = accounts.get(key) or {}
                if (
                    key in targets
                    or str(rec.get("uid", "")).strip() in targets
                    or str(rec.get("auth_uid", "")).strip() in targets
                ):
                    accounts.pop(key, None)
            self._save_unlocked(data)


stats_store = PersistentStatsStore()
