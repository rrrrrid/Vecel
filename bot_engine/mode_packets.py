# -*- coding: utf-8 -*-
"""
Verified Solo Clash Squad (mode=15) & Lone Wolf (mode=43) 0315/0314 packet builders
plus 0300 Match-Found mode_id/map_id extractor shared by app.py and main.py.
"""
from typing import Any, Dict, Optional, Tuple
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad

# Exact verified Solo Clash Squad (15) & Lone Wolf (43) constants
_SOLO_CS_F12_1 = (
    "08FBA33CA27253B2021798056666000101F0000301EC01777A310EFC1303BBFC"
    "467625142201043067bfd446ca3ca4f96a68ee740000004f32321a0bcacfa16d"
)
_SOLO_CS_F12_3 = (
    "\u0076_YT\u0015\u0007\u0006L\u0005\u0002\u000f\tP\u0004\u0002\u0004\u0001\u0000\u0000"
    "\u0005P\u0006\t\u0001V\u0006\u0007SW\u0000SPSV\u0000WR\u0007\u0002T\u0013\u0001\u0003"
    "Ku[EEO\u001e\u0006\u001c\u0001\u001b\u0014\u0001\u0004I\u001aDf|\\WBsqXSHcuF\u001b"
    "Y]O\u0005TBBlZga\r\u0011\u0006L\u001d\u0000^q\u0019d\u0001B{\u0002SaBct\u0019[UBGMGTf"
    "\u0001\u0007\u0002\u000b\u0013\u0001\u0001Kaq@hclq_`PmBB|_\u000eA~G\u0004\u0005neYlsc"
    "\u000b\u0015\bL]Oh\u000fzG\u000ft\u0004eaYQX\u0001pXF_\\JAzMe]F\f\u0015\u0004J|\\j|If"
    "]}\u0000\u0005^GU[M\u001foYA\u0003Dyr\u0004\u0002~}\u000b\u0016\bJC\u0000WbH}Syp\u0001"
    "UrE]\u0007spUxOa[yWRS\n\u0013\u0007\rMZ\u0002~yzfBg\u0002z\u0006T]WwrWD\\q\u0004BS"
    "\u0007a\u0000C\u000f\u0014\u0003Jv\u001ezP|H{}DZtirqWIuccXwtgssQ\r\u0013\u0006K\u0001z"
    "\u001ag]f|IEcx`]Wz{@\u001bC\u0000u\u0000o\u001ahY\u000b\u0015\u0002\u0000N\u0003b\u0006"
    "\rpcaqeCssdu{E\u0006wFb{M\u0004\\x\u000b\u0015\u0003LR\u0003xBUruE_gd\u0007uZeOY\u0001"
    "b@{sEg\u0007\u0005s\b"
)
_SOLO_CS_F12_7 = "\u0012Tsuddx\u0012\u0011"
_SOLO_CS_F12_11 = (
    "\u0003bbSQ64lTLlgIAdV2KyoVldmgm19UvPMGwNFUmtspezIzQqEfojlInZ17BNVtPuFl8VHGMhePZppbOxt7/"
    "Xf0ITTsu6YK0ad1BTT6y1dHOIjwIMrFAJbCuhjQALX5w2+FmHpBnvvLc1OKaKZ9N/Jy2TNtkAao23bC93WYfrmR"
    "NYH3asOfFuexExNGC3SsSr73tkeLI4Aq0bIqOfcuIQ7i8LCQ7iGocTbpKV7LnVG4CBPaQGabBJOVvKvWgatGqIb"
    "28lEaM9XGorFtp08oAZyhOpMP5uc6yzr4uu61yg7JgBkLYMqwywyVfdHfG5VtEFkhdeAtJj6pqdHX/K0FerijF6"
    "FQn138RSrsR6cbEAf50p8pC3+2e8QiEfe1IFXML2lsZwYyWKKEOKiXunqX1/POWiTY0QLOPkW+P4wl+erkfSgIQ"
    "iUdBznm+xd0JAmnI5ewjDefEifsMcp9Qj0lqwnas7WJFYPOqZdMgw57R086n7vDuxtCh+vBTx4a9CL9KDYY5wZ6"
    "Mr5pqjFSnyZuT/gnM4JnKbSob7K9Jwf4q7q71j1bIVE7SeHzI4oIiPncvQ8Nw1Y/Z2OfvGoBjzBuW6gDPh83XlL"
    "pS0sMlgGew5LjL7dnr2ZRs8lshClf5lg="
)

_CS43_F12_1 = (
    "088B8238A2425B8B020101000000000700140001000C0002A067394D0F0000004676251400000001"
    "0000000000000000000000000000004f00000000cacfa16d"
)
_CS43_F12_7 = "\u0012ftvipV\t\u0012\u0011"
_CS43_F12_11 = (
    "\u0003bbSQ6/Du7Rd/AdV2KyoVlS1It2Mco+mRgJ/PabJ0r6PfwcscgJbKxfm5Wh9M9Bb5JuL/AVdLdhKafSW5ttO/"
    "ZP0JM3/cgq4J81yhESa692t5xc6Uy5KX/4okqAX1KsFUV3h7UhD8rC7trNuxDX8wMfz2rzyBCCHKCkHeQYEXSlN5"
    "l7WK5xna3Bgqc4/y5j+HfuLxZRizrBOKy9pb8+c5lERaLIdvm7bp7BdyaSi2soYhZ58p7jWBAAO9dRBnCjbeSrg3"
    "nVMUpvjBnus+UW9dVRH2w8+ThuM4LBjTfUKtwKJcNzhuRWxDVM+ALis3IwPDoXbeoo37W/dbET+vorL0tanIqPac"
    "JCmwUwe0Wi3uJixFp4TSKRt70vO26G5T8bC2PtVOWIWGH9bslZm6zi5XfGK4smBVxubWOVi9HB7R+9aaq/NUs3Bc"
    "4RFRwUPgp6J3tEMywcWKrJpF1/XkNIfnKJqSHjVstam6uF6uWlpztXN/6/sn9Ar6j1mjMoPCoSu2njTLZSfVjik7"
    "786K/A9vN6o1ZxY/gvWFkfytC413dQIZqHWxICXw2ebunHmdoFuKx03t1VwfaDi6fVsofRzRnp4U8firAJ5JgGht"
)

_SHARED_F9 = b"\x01\x07\x09\x0a\x0b\x12\x19 \"'"
_SHARED_F20 = b"\x08\x15"
_SHARED_F21 = "a_2342091806014554718"


def _encode_varint(n: int) -> bytes:
    out = bytearray()
    if n < 0:
        n &= 0xFFFFFFFFFFFFFFFF
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            b |= 0x80
        out.append(b)
        if not n:
            break
    return bytes(out)


def _pb_varint(fn: int, val: int) -> bytes:
    return _encode_varint((fn << 3) | 0) + _encode_varint(val)


def _pb_length(fn: int, val: Any) -> bytes:
    enc = val.encode("utf-8") if isinstance(val, str) else bytes(val)
    return _encode_varint((fn << 3) | 2) + _encode_varint(len(enc)) + enc


def encode_proto_fields(fields: Dict[Any, Any]) -> bytes:
    packet = bytearray()
    for field, value in fields.items():
        fn = int(field)
        if isinstance(value, dict):
            packet.extend(_pb_length(fn, encode_proto_fields(value)))
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    packet.extend(_pb_length(fn, encode_proto_fields(item)))
                elif isinstance(item, str):
                    packet.extend(_pb_length(fn, item))
                elif isinstance(item, (bytes, bytearray)):
                    packet.extend(_pb_length(fn, bytes(item)))
                elif isinstance(item, bool):
                    packet.extend(_pb_varint(fn, 1 if item else 0))
                elif isinstance(item, int):
                    packet.extend(_pb_varint(fn, item))
        elif isinstance(value, bool):
            packet.extend(_pb_varint(fn, 1 if value else 0))
        elif isinstance(value, int):
            packet.extend(_pb_varint(fn, value))
        elif isinstance(value, str):
            packet.extend(_pb_length(fn, value))
        elif isinstance(value, (bytes, bytearray)):
            packet.extend(_pb_length(fn, bytes(value)))
    return bytes(packet)


def wrap_tcp_packet(proto_bytes: bytes, pkt_prefix: str, key: Any, iv: Any) -> bytes:
    if isinstance(key, str):
        key = bytes.fromhex(key) if len(key) == 32 else key.encode("utf-8")
    if isinstance(iv, str):
        iv = bytes.fromhex(iv) if len(iv) == 32 else iv.encode("utf-8")
    enc = AES.new(key, AES.MODE_CBC, iv).encrypt(pad(proto_bytes, 16)).hex()
    plen = len(enc) // 2
    hexlen = hex(plen)[2:]
    if len(hexlen) % 2 != 0:
        hexlen = "0" + hexlen
    total_pad = max(0, 12 - len(pkt_prefix) - len(hexlen))
    return bytes.fromhex(pkt_prefix + ("0" * total_pad) + hexlen + enc)


def build_clash_squad_start_packet(
    search_region: str,
    client_version: str,
    key: Any,
    iv: Any,
    pkt_region: Optional[str] = None,
) -> bytes:
    reg = str(search_region or "BD").upper()
    preg = str(pkt_region or reg).upper()
    prefix = "0314" if preg == "IND" else "0315"
    fields = {
        1: 1,
        2: {
            1: b"\x01",
            2: 15,
            7: {1: "IDC3", 2: 3000, 3: reg},
            8: 1,
            9: _SHARED_F9,
            11: 1,
            12: {
                1: _SOLO_CS_F12_1,
                2: 1487,
                3: _SOLO_CS_F12_3,
                4: "y_XP",
                6: 11,
                7: _SOLO_CS_F12_7,
                8: str(client_version or "1.132.9"),
                9: 3,
                10: 2,
                11: _SOLO_CS_F12_11,
            },
            20: _SHARED_F20,
            21: _SHARED_F21,
        },
    }
    return wrap_tcp_packet(encode_proto_fields(fields), prefix, key, iv)


def build_lone_wolf_start_packet(
    search_region: str,
    client_version: str,
    key: Any,
    iv: Any,
    pkt_region: Optional[str] = None,
) -> bytes:
    reg = str(search_region or "BD").upper()
    preg = str(pkt_region or reg).upper()
    prefix = "0314" if preg == "IND" else "0315"
    fields = {
        1: 1,
        2: {
            1: b"\x0b",
            2: 43,
            7: {1: "IDC2", 2: 89, 3: reg},
            8: 1,
            9: _SHARED_F9,
            11: 1,
            12: {
                1: _CS43_F12_1,
                2: 169,
                3: _SOLO_CS_F12_3,
                4: "y_XP",
                6: 11,
                7: _CS43_F12_7,
                8: str(client_version or "1.132.9"),
                9: 3,
                10: 2,
                11: _CS43_F12_11,
            },
            20: _SHARED_F20,
            21: _SHARED_F21,
        },
    }
    return wrap_tcp_packet(encode_proto_fields(fields), prefix, key, iv)


def build_fast_mode_start_packet(
    mode_id: int,
    search_region: str,
    client_version: str,
    key: Any,
    iv: Any,
    pkt_region: Optional[str] = None,
) -> bytes:
    if int(mode_id) == 43:
        return build_lone_wolf_start_packet(
            search_region=search_region,
            client_version=client_version,
            key=key,
            iv=iv,
            pkt_region=pkt_region,
        )
    return build_clash_squad_start_packet(
        search_region=search_region,
        client_version=client_version,
        key=key,
        iv=iv,
        pkt_region=pkt_region,
    )


def extract_match_found_mode_map(
    res_dict: Any,
    fallback_mode: int = 1,
    fallback_map: int = 1,
) -> Tuple[int, int]:
    """
    Extract exact game_mode (field 7) and map_id (field 6) from decoded 0300 match-found payload
    nested under field '5'. Falls back cleanly to caller defaults if absent or non-positive.
    """
    mode_id = int(fallback_mode or 1)
    map_id = int(fallback_map or 1)
    if not isinstance(res_dict, dict):
        return mode_id, map_id

    f5_wrap = res_dict.get("5") or res_dict.get(5)
    f5 = f5_wrap.get("data") if isinstance(f5_wrap, dict) and "data" in f5_wrap else f5_wrap
    if not isinstance(f5, dict):
        return mode_id, map_id

    def _get_int(field_key: str) -> Optional[int]:
        raw = f5.get(field_key)
        if raw is None and field_key.isdigit():
            raw = f5.get(int(field_key))
        val = raw.get("data") if isinstance(raw, dict) and "data" in raw else raw
        try:
            num = int(val)
            return num if num > 0 else None
        except Exception:
            return None

    parsed_map = _get_int("6")
    parsed_mode = _get_int("7")
    return (parsed_mode or mode_id), (parsed_map or map_id)


def extract_external_team_mode_hint(dec_dict: Any) -> Optional[Dict[str, Any]]:
    """
    Recursively scans a decoded 0500 team/lobby protobuf dictionary for IDC* mode blocks
    such as {1: 'IDC3', 2: <mode_int>, 3: <region>}. Useful when a real player invites a bot
    to a BR-Ranked or custom lobby so logs reveal the exact live Garena lobby code.
    """
    if not isinstance(dec_dict, dict):
        return None

    def _unwrap(val: Any) -> Any:
        if isinstance(val, dict) and "data" in val and ("wire_type" in val or len(val) <= 2):
            return val["data"]
        return val

    def _scan(node: Any, depth: int = 0) -> Optional[Dict[str, Any]]:
        if depth > 6 or not isinstance(node, dict):
            return None
        f1 = _unwrap(node.get("1") if "1" in node else node.get(1))
        f2 = _unwrap(node.get("2") if "2" in node else node.get(2))
        f3 = _unwrap(node.get("3") if "3" in node else node.get(3))
        if isinstance(f1, str) and f1.startswith("IDC"):
            try:
                code_num = int(f2)
                if code_num > 0:
                    return {
                        "idc": f1,
                        "code": code_num,
                        "region": str(f3 or "").strip().upper(),
                    }
            except Exception:
                pass
        for v in node.values():
            inner = _unwrap(v)
            if isinstance(inner, dict):
                found = _scan(inner, depth + 1)
                if found:
                    return found
        return None

    return _scan(dec_dict)


def pop_tcp_frames(buf: bytearray) -> list:
    """
    Extract complete Garena gateway TCP frames ([2B cmd][3B big-endian payload_len][payload])
    from a streaming bytearray buffer. Handles coalesced packets, fragmented large packets,
    and short 2-byte 0200 keepalive ACKs without deadlocking.
    """
    frames = []
    while len(buf) >= 2:
        # Handle short 2-byte keepalive ACK (0200) followed immediately by another packet
        if buf[0] == 0x02 and buf[1] == 0x00:
            if len(buf) == 2:
                frames.append(bytes(buf))
                buf.clear()
                break
            if len(buf) >= 4 and buf[3] == 0x00 and buf[2] in (0x01, 0x02, 0x03, 0x04, 0x05, 0x06):
                frames.append(bytes(buf[:2]))
                del buf[:2]
                continue

        if len(buf) < 5:
            break

        if buf[1] in (0x00, 0x14, 0x15, 0x19):
            plen = int.from_bytes(buf[2:5], "big")
            if plen < 65536:
                total = 5 + plen
                if len(buf) >= total:
                    frames.append(bytes(buf[:total]))
                    del buf[:total]
                    continue
                # Wait for remaining fragmented bytes
                break

        # Fallback: unframed packet chunk — emit as-is so buffer never stalls
        frames.append(bytes(buf))
        buf.clear()
        break

    return frames


def extract_team_invite_details(
    dec_dict: Any,
    own_uid: str = "",
    own_acc_id: str = "",
    guild_id: str = "",
) -> Dict[str, Any]:
    """
    Safely extract (inviter, group_id, team_code, hint_0500, target_key) from a decoded 0500
    team/invite protobuf dict without mistaking 7-digit team codes, 10-digit Unix timestamps,
    guild IDs, or analytics_uid strings ('a_...') for inviter/group_id.
    """
    if not isinstance(dec_dict, dict):
        return {
            "inviter": None,
            "group_id": None,
            "team_code": None,
            "hint_0500": None,
            "target_key": None,
        }

    def _unwrap_val(v: Any) -> Any:
        if isinstance(v, dict) and "data" in v and ("wire_type" in v or len(v) <= 2):
            return v["data"]
        return v

    def _unwrap_node(d: Any, key: Any) -> Any:
        if not isinstance(d, dict):
            return None
        v = d.get(key) if key in d else d.get(str(key))
        return _unwrap_val(v)

    def _get_scalar_or_child(d: Any, key: Any) -> Any:
        v = _unwrap_node(d, key)
        if isinstance(v, dict):
            for kk in ("1", "2", "3", "4", "5", "6", "7", "8"):
                vv = _unwrap_node(v, kk)
                if vv is not None and not isinstance(vv, dict):
                    return vv
        return v

    target_dict = dec_dict
    target_key = None
    for kp in ("5", "4", "6", "2", "1"):
        u = _unwrap_node(dec_dict, kp)
        if isinstance(u, dict) and len(u) >= 2:
            target_dict = u
            target_key = kp
            break

    hint_0500 = extract_external_team_mode_hint(dec_dict)

    exclude_ids = {str(x).strip() for x in (own_uid, own_acc_id, guild_id) if x and str(x).strip()}

    # 1. Extract 7-digit team code from standard team-code fields first
    tc: Optional[str] = None
    for container in (target_dict, dec_dict):
        if tc or not isinstance(container, dict):
            break
        for fk in ("11", "5", "3"):
            cand = _get_scalar_or_child(container, fk)
            if cand is not None and not isinstance(cand, bool):
                cs = str(cand).strip()
                if cs.isdigit() and len(cs) == 7 and cs not in exclude_ids:
                    tc = cs
                    break

    # 2. Extract group_id (prioritize field 8, then field 10, then scan skipping analytics/urls)
    def _is_group_id(val: Any) -> bool:
        if not isinstance(val, str):
            return False
        s = val.strip()
        if not (18 <= len(s) <= 48):
            return False
        if s.startswith("a_") or s.startswith("http://") or s.startswith("https://"):
            return False
        if any(ch.isspace() for ch in s):
            return False
        return True

    group_id: Optional[str] = None
    for container in (target_dict, dec_dict):
        if group_id or not isinstance(container, dict):
            break
        for fk in ("8", "10"):
            cand = _unwrap_node(container, fk)
            if _is_group_id(cand):
                group_id = cand.strip()
                break
        if not group_id:
            for fk in list(container.keys()):
                cand = _unwrap_node(container, fk)
                if _is_group_id(cand):
                    group_id = cand.strip()
                    break

    # 3. Extract inviter UID (exclude own UIDs, guild_id, team_code, timestamps)
    def _is_valid_uid(val: Any) -> Optional[str]:
        if val is None or isinstance(val, bool) or isinstance(val, dict):
            return None
        s = str(val).strip()
        if not s.isdigit() or not (6 <= len(s) <= 15):
            return None
        if s in exclude_ids or (tc and s == tc):
            return None
        n = int(s)
        if 1580000000 <= n <= 2150000000:
            return None
        if 1580000000000 <= n <= 2150000000000:
            return None
        return s

    inviter: Optional[str] = None
    priority_keys = ("1", "2", "3", "4", "6", "7", "13", "15", "20", "5", "9", "10", "12", "14")
    for container in (target_dict, dec_dict):
        if inviter or not isinstance(container, dict):
            break
        seen_keys = set()
        for fk in list(priority_keys) + [str(k) for k in container.keys()]:
            if fk in seen_keys:
                continue
            seen_keys.add(fk)
            cand = _get_scalar_or_child(container, fk)
            uid_cand = _is_valid_uid(cand)
            if uid_cand:
                inviter = uid_cand
                break

    return {
        "inviter": inviter,
        "group_id": group_id,
        "team_code": tc,
        "hint_0500": hint_0500,
        "target_key": target_key,
    }

