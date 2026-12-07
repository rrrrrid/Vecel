# -*- coding: utf-8 -*-
# ═══════════════════════════════════════════════════════════════════
#  SachinDev X FFFZ — Squad Bot (Create → Invite → Accept → PK → In-Game)
# ═══════════════════════════════════════════════════════════════════
import sys, asyncio, httpx, random, json, socket, struct, time, os, uuid
import itertools, secrets, traceback, base64, string
from datetime import datetime
from typing import Dict, List, Optional, Tuple, Any

if sys.platform == "win32":
    try:
        if hasattr(sys.stdout, 'reconfigure'):
            sys.stdout.reconfigure(encoding='utf-8', errors='replace')
            sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass

from google_play_scraper import app as play_scraper
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad
from protobuf_decoder.protobuf_decoder import Parser
from message_ids import MESSAGE_ID_TO_NAME
from guild_wars_schedule import load_runtime_match_mode
from mode_packets import (
    build_fast_mode_start_packet,
    extract_external_team_mode_hint,
    extract_match_found_mode_map,
    extract_team_invite_details,
    pop_tcp_frames,
)
from cluster_safety import (
    load_runtime_cluster_config,
    proxy_pool,
    quarantine_tracker,
    create_httpx_client,
    mask_proxy_url,
)
import RbcTeam_pb2
import RbcFF_pb2
import StartMatch_pb2
import thunderFF_pb2

from dashboard_server import bot_state, start_web_dashboard
from stats_store import parse_personal_show_profile, stats_store

# ═══════════════════════════ CONFIG ═══════════════════════════
WEB_HOST = "0.0.0.0"
WEB_PORT = 20333
ACCOUNTS_FILE = "accounts.json"
TOKEN_CACHE_FILE = "token_cache.json"
DEVICES_FILE = "devices.json"
TOKEN_CACHE_TTL = 2592000

START_MATCH_INTERVAL    = 4.0
NEW_MATCH_DELAY         = 6.0
MAX_MATCH_DURATION      = 3000
MATCH_IDLE_TIMEOUT      = 90.0
EXP_REFRESH_INTERVAL    = 30.0
EXP_REFRESH_AFTER_MATCH_DELAY = 9.0
MAX_CONSECUTIVE_PARSE_FAILURES = 5
NON_MATCH_RECONNECT_DELAY      = 1.0

# ⭐ Only Battle Royale
BR_MODE_ID             = 1
BR_MAP_ID              = 1

ANTI_AFK_MIN_INTERVAL  = 1.8
ANTI_AFK_MAX_INTERVAL  = 3.5

MATCH_SEARCH_TIMEOUT   = 90.0
MATCH_WATCHDOG_CHECK   = 30.0
REGION_ROTATION_LIST   = ["ID", "SG", "TH", "MY", "VN", "PH"]
REGION_ROTATE_EVERY_N  = 2
MAX_SEARCH_ATTEMPTS    = 25

SAFE_PLAY_MODE        = True
BYPASS_TIMING_JITTER  = True
BYPASS_PACKET_JITTER  = True
BYPASS_HELLO_DELAY    = True
BYPASS_KA_JITTER      = True

ENABLE_SPEED_MOVEMENT       = True
MOVEMENT_SPEED_MIN          = 1.0
MOVEMENT_SPEED_MAX          = 1.4
MOVEMENT_PATTERN            = "circle"
MOVEMENT_TICK_MS            = 240
MOVEMENT_RADIUS             = 180
MOVEMENT_UPDATE_SPEED_EVERY = 4.0
MOVEMENT_STATE_IDLE_CHANCE   = 0.10
MOVEMENT_STATE_WALK_CHANCE   = 0.28
MOVEMENT_STATE_RUN_CHANCE    = 0.32
MOVEMENT_STATE_SPRINT_CHANCE = 0.10
MOVEMENT_STATE_JUMP_CHANCE   = 0.08
MOVEMENT_STATE_CROUCH_CHANCE = 0.06
MOVEMENT_STATE_PRONE_CHANCE  = 0.06

ENABLE_HTTP_PING = True
PING_INTERVAL    = 20.0
PING_TIMEOUT     = 8.0
PING_URL         = "https://loginbp.ppmainecoonghj.com/Ping"
PING_REAL_IP     = "103.109.214.211"

FALLBACK_UID = ""
FALLBACK_PASSWORD = ""

# ═══════════════════════════ SQUAD CONFIG ═══════════════════════════
AUTO_MATCH_ENABLED      = False  # Passive lobby standby: stay ONLINE, accept invites, ready up, enter host match
TEAM_MODE               = True
TEAM_SIZE               = 4
TEAM_PEER_WAIT_TIMEOUT  = 90.0
TEAM_CREATE_WAIT        = 4.0
TEAM_INVITE_CYCLE_WAIT  = 4.0
TEAM_INVITE_MAX_TIME    = 120.0
TEAM_HEARTBEAT_INTERVAL = 3.0
TEAM_IDLE_ITERS_TEAM    = 1800
TEAM_MEMBER_START_DELAY = 20.0
TEAM_FINAL_WAIT         = 8.0
TEAM_READY_DELAY = 5.0
_accept_friend_request = True
DEBUG_TEAM_PACKETS      = True
_recent_invite_accepts: Dict[Tuple[str, str, str], float] = {}

# ═══════════════════════════ ANTI-BAN ═══════════════════════════
def bypass_jitter(base, spread=0.35):
    if not (SAFE_PLAY_MODE and BYPASS_TIMING_JITTER): return base
    return max(0.05, base + random.uniform(-spread, spread))

def bypass_packet_jitter(base, spread_ratio=0.35):
    if not (SAFE_PLAY_MODE and BYPASS_PACKET_JITTER): return base
    return max(0.1, base + random.uniform(-base * spread_ratio, base * spread_ratio))

def bypass_hello_delay():
    if not (SAFE_PLAY_MODE and BYPASS_HELLO_DELAY): return 0.0
    return random.uniform(0.05, 0.45)

def bypass_ka_jitter(base=5.0):
    if not (SAFE_PLAY_MODE and BYPASS_KA_JITTER): return base
    return max(3.0, base + random.uniform(-0.8, 1.2))

def bypass_human_reconnect_delay(attempt):
    if not (SAFE_PLAY_MODE and BYPASS_TIMING_JITTER): return min(attempt * 0.5, 2.0)
    return max(0.05, min(attempt * 0.5, 2.0) + random.uniform(-0.4, 0.7))

# ═══════════════════════════ DEVICE ═══════════════════════════
def _rand_android_dir_token() -> str:
    return base64.urlsafe_b64encode(os.urandom(16)).decode("ascii")

def _generate_new_device() -> dict:
    dev_list = [
        ("Samsung", "SM-G998B", "Adreno (TM) 660", "Android OS 12 / API-31 (SP1A.210812.016)", "OpenGL ES 3.2 V@0530.0", "ARM64 FP ASIMD AES | 2840 | 8", "Grameenphone", "Dhaka", "103.112.54"),
        ("Samsung", "SM-A546E", "Mali-G68 MC4", "Android OS 13 / API-33 (TP1A.220624.014)", "OpenGL ES 3.2 v1.r38p1-01eac0", "ARM64 FP ASIMD AES | 2400 | 8", "Banglalink", "Chattogram", "103.145.78"),
        ("Xiaomi", "2201122G", "Adreno (TM) 730", "Android OS 13 / API-33 (TKQ1.220829.002)", "OpenGL ES 3.2 V@0615.0", "ARM64 FP ASIMD AES | 3000 | 8", "Robi", "Sylhet", "118.179.42"),
        ("Xiaomi", "22111317G", "Mali-G57 MC2", "Android OS 14 / API-34 (UP1A.231005.007)", "OpenGL ES 3.2 v1.r49p1-03bet0", "ARM64 FP ASIMD AES | 2200 | 8", "Grameenphone", "Khulna", "103.218.24"),
        ("Realme", "RMX3700", "Mali-G710", "Android OS 14 / API-34 (UP1A.231005.007)", "OpenGL ES 3.2 v1.r44p0-01eac0", "ARM64 FP ASIMD AES | 2600 | 8", "Airtel", "Rajshahi", "103.134.91"),
        ("Realme", "RMX3660", "Adreno (TM) 619", "Android OS 13 / API-33 (TP1A.220905.001)", "OpenGL ES 3.2 V@0530.0", "ARM64 FP ASIMD AES | 2200 | 8", "Teletalk", "Rangpur", "103.92.114"),
        ("OnePlus", "CPH2451", "Adreno (TM) 740", "Android OS 13 / API-33 (TP1A.220905.001)", "OpenGL ES 3.2 V@0676.0", "ARM64 FP ASIMD AES | 3200 | 8", "Grameenphone", "Dhaka", "45.125.220"),
        ("OPPO", "CPH2611", "Adreno (TM) 720", "Android OS 14 / API-34 (UKQ1.230924.001)", "OpenGL ES 3.2 V@0615.0", "ARM64 FP ASIMD AES | 2500 | 8", "Banglalink", "Barishal", "103.163.112"),
        ("Vivo", "V2230", "Mali-G610 MC6", "Android OS 13 / API-33 (TP1A.220624.014)", "OpenGL ES 3.2 v1.r38p1-01eac0", "ARM64 FP ASIMD AES | 2800 | 8", "Robi", "Cumilla", "116.58.201"),
        ("POCO", "22101320G", "Adreno (TM) 642L", "Android OS 13 / API-33 (TKQ1.221114.001)", "OpenGL ES 3.2 V@0530.0", "ARM64 FP ASIMD AES | 2400 | 8", "Grameenphone", "Mymensingh", "103.197.152"),
        ("Infinix", "X6833B", "Mali-G57 MC2", "Android OS 14 / API-34 (UP1A.231005.007)", "OpenGL ES 3.2 v1.r49p1-03bet0", "ARM64 FP ASIMD AES | 2200 | 8", "Airtel", "Khulna", "103.81.70"),
        ("Samsung", "SM-E135F", "Mali-G52 MC2", "Android OS 14 / API-34 (UP1A.231005.007)", "OpenGL ES 3.2 v1.r49p1-03bet0", "ARM64 FP ASIMD AES | 2000 | 8", "Grameenphone", "Dhaka", "103.151.44"),
    ]
    brand, model, gpu, os_ver, gl_ver, cpu_info, carrier, city, ip_prefix = random.choice(dev_list)
    sw, sh = random.choice([(1080, 2400), (1440, 3200), (720, 1600), (1080, 2340)])
    ext_total = random.randint(96000, 128000)
    ext_avail = int(ext_total * random.uniform(0.38, 0.72))
    int_avail = random.randint(640, 2048)
    disk_avail = ext_avail + random.randint(250, 950)
    return {
        "unique_device_id": f"Google|{uuid.uuid4()}",
        "brand": brand,
        "model": model,
        "gpu_renderer": gpu,
        "system_software": os_ver,
        "gl_ver": gl_ver,
        "processor_details": cpu_info,
        "carrier": carrier,
        "city": city,
        "client_ip_prefix": ip_prefix,
        "screen_width": sw,
        "screen_height": sh,
        "screen_dpi": str(random.choice([320, 360, 400, 420, 440])),
        "memory": random.randint(3600, 8192),
        "apk_outer_token": _rand_android_dir_token(),
        "apk_inner_token": _rand_android_dir_token(),
        "storage_ext_total": str(ext_total),
        "storage_ext_avail": str(ext_avail),
        "storage_int_avail": str(int_avail),
        "storage_disk_avail": str(disk_avail),
        "analytics_uid": "a_" + "".join(random.choices(string.digits, k=19)),
        "team_hash_8": f"{random.getrandbits(32):08x}",
        "client_ip": f"{ip_prefix}.{random.randint(2, 250)}",
    }

def _enrich_device_profile(existing_dev: dict) -> Tuple[dict, bool]:
    """Backfills missing persistent fingerprint fields on legacy device entries without breaking identity."""
    template = _generate_new_device()
    changed = False
    for k, v in template.items():
        if k not in existing_dev or not existing_dev[k]:
            existing_dev[k] = v
            changed = True
    return existing_dev, changed

def rotate_session_fingerprint(device_profile: Optional[dict] = None) -> dict:
    """Produces safe per-session rotating network/session telemetry while keeping APK constants intact."""
    dev = device_profile or _generate_new_device()
    prefix = str(dev.get("client_ip_prefix") or f"103.{random.randint(4,240)}.{random.randint(1,254)}")
    model = str(dev.get("model") or "SM-G998B")
    sys_sw = str(dev.get("system_software") or "Android 13")
    android_ver = "14" if "14" in sys_sw else ("13" if "13" in sys_sw else "12")
    return {
        "client_ip": f"{prefix}.{random.randint(2, 250)}",
        "loading_time_1": random.randint(10800, 21800),
        "loading_time_2": random.randint(12000, 24500),
        "session_hex_102": f"{random.getrandbits(72):018x}",
        "session_metric_104": str(random.randint(48000, 59999)),
        "dalvik_ua": f"Dalvik/2.1.0 (Linux; U; Android {android_ver}; {model})",
        "msdk_inspect_ua": f"GarenaMSDK/4.0.44({model} ;Android {android_ver};en;GB;)",
    }

def get_device_for_account(account_identifier):
    devices = {}
    if os.path.exists(DEVICES_FILE):
        try:
            with open(DEVICES_FILE, "r", encoding="utf-8") as f:
                devices = json.load(f)
                if not isinstance(devices, dict): devices = {}
        except Exception: devices = {}
    key = str(account_identifier)
    if key in devices and isinstance(devices[key], dict):
        enriched, changed = _enrich_device_profile(devices[key])
        if changed:
            devices[key] = enriched
            try:
                with open(DEVICES_FILE, "w", encoding="utf-8") as f:
                    json.dump(devices, f, indent=2)
            except Exception: pass
        return enriched
    dev = _generate_new_device()
    devices[key] = dev
    try:
        with open(DEVICES_FILE, "w", encoding="utf-8") as f:
            json.dump(devices, f, indent=2)
    except Exception: pass
    return dev

# ═══════════════════════════ DNS ═══════════════════════════
_DNS_CACHE: Dict[str, Tuple[str, float]] = {}
_DNS_CACHE_TTL = 300.0

async def resolve_host_cloudflare(hostname):
    if not hostname: return hostname
    parts = hostname.split('.')
    if len(parts) == 4 and all(p.isdigit() for p in parts): return hostname
    now = time.time()
    if hostname in _DNS_CACHE:
        ip, exp = _DNS_CACHE[hostname]
        if now < exp: return ip
    try:
        loop = asyncio.get_running_loop()
        info = await loop.getaddrinfo(hostname, None, family=socket.AF_INET)
        if info:
            ip = info[0][4][0]
            _DNS_CACHE[hostname] = (ip, now + _DNS_CACHE_TTL)
            return ip
    except Exception: pass
    return hostname

def optimize_tcp_socket(sock):
    try:
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 65536)
    except Exception: pass

def optimize_udp_socket(sock):
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 131072)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 131072)
    except Exception: pass

# ═══════════════════════════ HTTP CLIENT ═══════════════════════════
client = httpx.AsyncClient(verify=False, timeout=10.0,
    limits=httpx.Limits(max_connections=100, max_keepalive_connections=50))
headers = {
    'User-Agent': 'UnityPlayer/2018.4.12f1 (UnityWebRequest/1.0, libcurl/8.5.0-DEV)',
    'Connection': 'Keep-Alive', 'Accept-Encoding': 'gzip',
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Unity-Version': '2018.4.12f1', 'X-GA-SV': '1789535859',
    'X-GA': 'v1 1', 'ReleaseVersion': 'OB55'
}

AES_KEY = b'Yg&tc%DEuh6%Zc^8'
AES_IV  = b'6oyZDr22E3ychjM%'

CRC7_TABLE = bytes([
    0,9,18,27,36,45,54,63,72,65,90,83,108,101,126,119,25,16,11,2,61,52,47,38,
    81,88,67,74,117,124,103,110,50,59,32,41,22,31,4,13,122,115,104,97,94,87,76,69,
    43,34,57,48,15,6,29,20,99,106,113,120,71,78,85,92,100,109,118,127,64,73,82,91,
    44,37,62,55,8,1,26,19,125,116,111,102,89,80,75,66,53,60,39,46,17,24,3,10,
    86,95,68,77,114,123,96,105,30,23,12,5,58,51,40,33,79,70,93,84,107,98,121,112,
    7,14,21,28,35,42,49,56,65,72,83,90,101,108,119,126,9,0,27,18,45,36,63,54,
    88,81,74,67,124,117,110,103,16,25,2,11,52,61,38,47,115,122,97,104,87,94,69,76,
    59,50,41,32,31,22,13,4,106,99,120,113,78,71,92,85,34,43,48,57,6,15,20,29,
    37,44,55,62,1,8,19,26,109,100,127,118,73,64,91,82,60,53,46,39,24,17,10,3,
    116,125,102,111,80,89,66,75,23,30,5,12,51,58,33,40,95,86,77,68,123,114,105,96,
    14,7,28,21,42,35,56,49,70,79,84,93,98,107,112,121,
])
_DELTA = 0x9E3779B9
_ROUNDS = 16
_FIELD_SIZES = {0:1, 1:2, 2:2, 3:1, 4:2}
_FIELD_NAMES = {0:"sendOption", 1:"cmd", 2:"orderId", 3:"flags", 4:"length"}

# ═══════════════════════════ LOG ═══════════════════════════
class Colors:
    GREEN='\033[92m'; FAIL='\033[91m'; WARNING='\033[93m'
    CYAN='\033[96m'; MAGENTA='\033[95m'; WHITE='\033[97m'; ENDC='\033[0m'

def print_colored(t, c=Colors.WHITE):
    try: print(f"{c}{t}{Colors.ENDC}")
    except Exception: pass

def print_success(t):
    print_colored(f"[+] {t}", Colors.GREEN)
    try: bot_state.log(t, "success")
    except Exception: pass

def print_error(t):
    print_colored(f"[-] {t}", Colors.FAIL)
    try: bot_state.log(t, "error")
    except Exception: pass

def print_warning(t):
    print_colored(f"[!] {t}", Colors.WARNING)
    try: bot_state.log(t, "warning")
    except Exception: pass

def print_info(t):
    print_colored(f"[i] {t}", Colors.CYAN)
    try: bot_state.log(t, "info")
    except Exception: pass

def get_proto_field(d, key, default=None):
    if not d or not isinstance(d, dict): return default
    if key in d:
        v = d[key].get('data'); return v if v is not None else default
    if str(key) in d:
        v = d[str(key)].get('data'); return v if v is not None else default
    return default

# ═══════════════════════════ MATCH COUNTER ═══════════════════════════
_match_counters: Dict[str, int] = {}
_match_counter_lock = asyncio.Lock()

async def _inc_match(uid):
    async with _match_counter_lock:
        _match_counters[uid] = _match_counters.get(uid, 0) + 1
        return _match_counters[uid]

async def _dec_match(uid):
    async with _match_counter_lock:
        if uid in _match_counters and _match_counters[uid] > 0:
            _match_counters[uid] -= 1
        return _match_counters.get(uid, 0)

async def _get_match_count(uid):
    async with _match_counter_lock:
        return _match_counters.get(uid, 0)

async def _get_total_match_count():
    async with _match_counter_lock:
        return sum(_match_counters.values())

# ═══════════════════════════ SQUAD STATE ═══════════════════════════
_team_state = {
    "peers": {},
    "leader_uid": None,
    "squad_leaders": set(),
    "peer_squad": {},
    "squads": {},
    "squad_members": {},
    "squad_status": {},
    "team_code": None,
    "pk_code": None,
    "members": set(),
    "members_lock": asyncio.Lock(),
    "lock": asyncio.Lock(),
}

def partition_squads(peers: List[str], squad_size: int = TEAM_SIZE) -> List[List[str]]:
    """Partition sorted peers into sequential squads of up to squad_size."""
    size = max(1, int(squad_size))
    ordered = sorted(str(p) for p in peers)
    return [ordered[i:i + size] for i in range(0, len(ordered), size)]

def _expected_active_bot_count() -> int:
    """Count unique non-paused, non-finished bot worker tasks eligible for queueing."""
    skip_statuses = {"IN_MATCH", "IN_MATCH (TEAM)", "RESTING", "PAUSED", "IDLE", "ERROR", "OFFLINE"}
    tasks_by_id = {}
    for k, task in list(bot_state.account_workers.items()):
        if not task or task.done():
            continue
        tasks_by_id.setdefault(id(task), set()).add(str(k))
    eligible = 0
    for tid, keys in tasks_by_id.items():
        all_keys = set(keys)
        for k in list(keys):
            mapped = bot_state.auth_to_game_id.get(k) or bot_state.game_to_auth_id.get(k)
            if mapped:
                all_keys.add(str(mapped))
        if any(bot_state.is_paused(ak) for ak in all_keys):
            continue
        statuses = {
            str(bot_state.accounts[ak].get("status", "")).upper().strip()
            for ak in all_keys
            if ak in bot_state.accounts
        }
        if statuses & skip_statuses:
            continue
        eligible += 1
    return max(1, eligible)

def assign_peer_to_squad_unlocked(state: dict, uid_str: str, squad_size: int = TEAM_SIZE):
    """Assigns uid_str (and any unassigned peers) to an open squad without disturbing launched/full squads."""
    peers_map = state["peers"]
    if uid_str not in peers_map:
        return None, [], False

    unassigned = sorted([p for p in peers_map.keys() if p not in state["peer_squad"]])
    if unassigned:
        open_statuses = {"forming", "inviting", "searching"}
        for idx in sorted(state["squads"].keys()):
            if not unassigned:
                break
            st = state.get("squad_status", {}).get(idx, "forming")
            if st not in open_statuses:
                continue
            while unassigned and len(state["squads"][idx]) < squad_size:
                p = unassigned.pop(0)
                state["squads"][idx].append(p)
                state["peer_squad"][p] = idx

        next_idx = (max(state["squads"].keys()) + 1) if state["squads"] else 0
        for chunk in partition_squads(unassigned, squad_size):
            state["squads"][next_idx] = list(chunk)
            state.setdefault("squad_status", {})[next_idx] = "forming"
            state.setdefault("squad_members", {})[next_idx] = set()
            for p in chunk:
                state["peer_squad"][p] = next_idx
            next_idx += 1

    active_leaders = set()
    for idx in sorted(state["squads"].keys()):
        sq = state["squads"][idx]
        if sq:
            active_leaders.add(sq[0])
    state["squad_leaders"] = active_leaders
    if 0 in state["squads"] and state["squads"][0]:
        state["leader_uid"] = state["squads"][0][0]
    else:
        state["leader_uid"] = next(iter(active_leaders), None)

    my_idx = state["peer_squad"].get(uid_str)
    if my_idx is None:
        return None, [], False
    sq_peers = list(state["squads"].get(my_idx, []))
    if not sq_peers:
        return None, [], False
    return my_idx, sq_peers, (sq_peers[0] == uid_str)

def _remove_peer_from_team_unlocked(state: dict, uid_str: str, mark_squad_status: Optional[str] = None):
    state["peers"].pop(uid_str, None)
    state["squad_leaders"].discard(uid_str)
    sq_idx = state["peer_squad"].pop(uid_str, None)
    if sq_idx is not None:
        if mark_squad_status:
            state.setdefault("squad_status", {})[sq_idx] = mark_squad_status
        if sq_idx in state["squads"]:
            state["squads"][sq_idx] = [p for p in state["squads"][sq_idx] if p != uid_str]
            if not state["squads"][sq_idx]:
                state["squads"].pop(sq_idx, None)
                state.get("squad_status", {}).pop(sq_idx, None)
            elif state["squads"][sq_idx] and state.get("squad_status", {}).get(sq_idx) not in ("in_match", "closed"):
                state["squad_leaders"].add(state["squads"][sq_idx][0])
    if state["leader_uid"] == uid_str:
        state["leader_uid"] = (
            state["squads"][0][0] if (0 in state["squads"] and state["squads"][0]) else None
        )

async def _team_member_join(uid, squad_idx=None, expected_size=TEAM_SIZE):
    uid = str(uid)
    if squad_idx is None:
        squad_idx = _team_state["peer_squad"].get(uid, 0)
    async with _team_state["members_lock"]:
        _team_state["members"].add(uid)
        sq_set = _team_state["squad_members"].setdefault(squad_idx, set())
        before = len(sq_set)
        sq_set.add(uid)
        after = len(sq_set)
    if after != before:
        print_success(f"[TEAM] 👥 Squad #{squad_idx+1} ({after}/{expected_size}) | joined: {uid}")
        try:
            sq_peers = _team_state["squads"].get(squad_idx, list(_team_state["peers"].keys()))
            for p_uid in list(sq_peers):
                role = "LEADER" if (p_uid in _team_state["squad_leaders"] or _team_state["leader_uid"] == p_uid) else "MEMBER"
                joined = p_uid in _team_state["members"]
                tag = f"IN_TEAM ({after}/{expected_size}) [{role}]" if joined else f"JOINING ({after}/{expected_size}) [{role}]"
                bot_state.update_status(p_uid, tag, 0)
        except Exception: pass
    return after

async def _team_member_leave(uid):
    uid = str(uid)
    sq_idx = _team_state["peer_squad"].get(uid)
    async with _team_state["members_lock"]:
        _team_state["members"].discard(uid)
        if sq_idx is not None and sq_idx in _team_state["squad_members"]:
            _team_state["squad_members"][sq_idx].discard(uid)
        else:
            for sset in _team_state["squad_members"].values():
                sset.discard(uid)

async def _team_member_count(squad_idx=None):
    async with _team_state["members_lock"]:
        if squad_idx is None:
            return len(_team_state["members"])
        return len(_team_state["squad_members"].get(squad_idx, set()))

async def _team_member_reset(keep_leader=True, squad_idx=None, leader_uid=None):
    async with _team_state["members_lock"]:
        if squad_idx is None:
            _team_state["members"].clear()
            if keep_leader and _team_state["leader_uid"]:
                _team_state["members"].add(_team_state["leader_uid"])
        else:
            sq_set = _team_state["squad_members"].setdefault(squad_idx, set())
            for member_uid in list(sq_set):
                _team_state["members"].discard(member_uid)
            sq_set.clear()
            if keep_leader and leader_uid:
                sq_set.add(str(leader_uid))
                _team_state["members"].add(str(leader_uid))

# ═══════════════════════════ TOKEN CACHE ═══════════════════════════
_token_cache_memo = {}
_token_cache_memo_time = 0.0
_TOKEN_CACHE_MEMO_TTL = 5.0

def _json_serializer(obj):
    if isinstance(obj, (bytes, bytearray)): return {"__bytes_hex__": bytes(obj).hex()}
    raise TypeError(f"not serializable: {type(obj)}")

def _json_deserializer(obj):
    if isinstance(obj, dict):
        if "__bytes_hex__" in obj and len(obj) == 1:
            try: return bytes.fromhex(obj["__bytes_hex__"])
            except Exception: return b""
        return {k: _json_deserializer(v) for k, v in obj.items()}
    if isinstance(obj, list): return [_json_deserializer(x) for x in obj]
    return obj

def _load_token_cache():
    global _token_cache_memo, _token_cache_memo_time
    now = time.time()
    if _token_cache_memo and (now - _token_cache_memo_time) < _TOKEN_CACHE_MEMO_TTL:
        return _token_cache_memo
    if not os.path.exists(TOKEN_CACHE_FILE): return {}
    try:
        with open(TOKEN_CACHE_FILE, "r", encoding="utf-8") as f:
            content = f.read().strip()
        if not content: return {}
        data = json.loads(content)
        if not isinstance(data, dict): raise ValueError("root must be dict")
        parsed = _json_deserializer(data)
        _token_cache_memo = parsed; _token_cache_memo_time = now
        return parsed
    except Exception as e:
        print_error(f"Token cache corrupt -> delete: {e}")
        try: os.remove(TOKEN_CACHE_FILE)
        except Exception: pass
        return {}

def _save_token_cache(cache):
    global _token_cache_memo, _token_cache_memo_time
    try:
        tmp = TOKEN_CACHE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cache, f, indent=2, default=_json_serializer)
        os.replace(tmp, TOKEN_CACHE_FILE)
        _token_cache_memo = cache; _token_cache_memo_time = time.time()
    except Exception as e: print_error(f"Cache save: {e}")

def cache_get(uid):
    cache = _load_token_cache()
    e = cache.get(str(uid))
    if not e: return None
    if time.time() - e.get("cached_at", 0) > TOKEN_CACHE_TTL:
        cache_invalidate(uid); return None
    if str(e.get("account_id", "")).isdigit(): e["account_id"] = int(e["account_id"])
    if not isinstance(e.get("login_payload_data"), (bytes, bytearray)):
        cache_invalidate(uid); return None
    return e

def cache_set(uid, data):
    cache = _load_token_cache()
    e = dict(data); e["cached_at"] = time.time()
    cache[str(uid)] = e; _save_token_cache(cache)
    print_success(f"[CACHE] Saved UID {uid}")

def cache_invalidate(uid):
    cache = _load_token_cache()
    if str(uid) in cache:
        del cache[str(uid)]; _save_token_cache(cache)

def _update_cache_profile(data, level, exp, rank_score=None, br_rank_id=None):
    try:
        keys = []
        if data.get('auth_uid'): keys.append(str(data['auth_uid']))
        if data.get('auth_token'): keys.append(f"tok_{data['auth_token'][:20]}")
        if not keys: return
        cache = _load_token_cache(); ch = False
        for k in keys:
            if k in cache and isinstance(cache[k], dict):
                cache[k]['level'] = level; cache[k]['exp'] = exp; ch = True
                if rank_score is not None and int(rank_score) > 0:
                    cache[k]['rank_score'] = int(rank_score)
                if br_rank_id is not None and int(br_rank_id) > 0:
                    cache[k]['br_rank_id'] = int(br_rank_id)
        if ch: _save_token_cache(cache)
    except Exception: pass

# ═══════════════════════════ ENCRYPTION ═══════════════════════════
async def aes_encrypt(payload, key, iv):
    return AES.new(key, AES.MODE_CBC, iv).encrypt(pad(payload, AES.block_size))

async def get_playstore_version():
    loop = asyncio.get_event_loop()
    res = await loop.run_in_executor(None, lambda: play_scraper('com.dts.freefireth', lang='hi', country='id'))
    return res.get("version")

async def version_config(proxy_url=None):
    app_version = await get_playstore_version()
    url = ("https://version.ggwhitehawk.com/live/ver.php"
           f"?version={app_version}&lang=hi&device=android&channel=android"
           "&appstore=googleplay&region=ID&whitelist_version=1.3.0&whitelist_sp_version=1.0.0")
    try:
        if proxy_url:
            async with create_httpx_client(proxy_url=proxy_url, timeout=10.0) as px_client:
                r = await px_client.get(url)
        else:
            r = await client.get(url)
        r.raise_for_status()
        d = r.json()
        su = d.get("server_url"); rv = d.get("remote_version"); lr = d.get("latest_release_version")
        if not su or not rv or not lr: return None
        return lr, rv, su
    except Exception: return None

async def get_access_token(uid, password, device_profile=None, proxy_url=None):
    url = "https://100067.connect.garena.com/oauth/guest/token/grant"
    dev = device_profile or get_device_for_account(str(uid))
    sfp = rotate_session_fingerprint(dev)
    hdrs = {
        "Host": "100067.connect.garena.com",
        "User-Agent": sfp["dalvik_ua"],
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept-Encoding": "gzip, deflate, br", "Connection": "close"
    }
    data = {
        "uid": uid, "password": password, "response_type": "token", "client_type": "2",
        "client_secret": "2ee44819e9b4598845141067b281621874d0d5d7af9d8f7e00c1e54715b7d1e3",
        "client_id": "100067"
    }
    for attempt in range(5):
        try:
            if proxy_url:
                async with create_httpx_client(proxy_url=proxy_url, timeout=12.0) as px_client:
                    r = await px_client.post(url, headers=hdrs, data=data)
            else:
                r = await client.post(url, headers=hdrs, data=data)
            if r.status_code == 200:
                d = r.json()
                oid = d.get("open_id"); at = d.get("access_token"); pf = d.get("platform", 4)
                if oid and at: return oid, at, pf
            if r.status_code in (401, 403):
                quarantine_tracker.record_failure(str(uid), f"OAuth HTTP {r.status_code}", fatal=True)
            if r.status_code == 429: await asyncio.sleep(1); continue
        except Exception: pass
        await asyncio.sleep(0.5)
    return None

async def parse_results(parsed):
    out = {}
    for r in parsed:
        fd = {"wire_type": r.wire_type}
        if r.wire_type in ("varint", "string", "bytes"): fd["data"] = r.data
        elif r.wire_type == "length_delimited":
            fd["data"] = await parse_results(r.data.results)
        out[r.field] = fd
    return out

async def decode_protobuf(data):
    parsed = Parser().parse(data)
    return json.dumps(await parse_results(parsed))

def decode_protobuf_dict_safe(data):
    try:
        parsed = Parser().parse(data)
        return _recursive_dict(parsed)
    except Exception: return {}

def _recursive_dict(results):
    out = {}
    for r in results:
        fd = {"wire_type": r.wire_type}
        if r.wire_type in ("varint", "string", "bytes"): fd["data"] = r.data
        elif r.wire_type == "length_delimited":
            if hasattr(r.data, "results"): fd["data"] = _recursive_dict(r.data.results)
            elif isinstance(r.data, list): fd["data"] = _recursive_dict(r.data)
            else: fd["data"] = str(r.data)
        out[str(r.field)] = fd
    return out

def _decode_proto_manual(data):
    """Manual protobuf decode (fallback)."""
    result = {}; offset = 0; data_len = len(data)
    while offset < data_len:
        header = 0; shift = 0
        while offset < data_len:
            b = data[offset]; offset += 1
            header |= (b & 0x7F) << shift
            if not (b & 0x80): break
            shift += 7
            if shift > 28: break
        if header == 0: break
        fn = header >> 3; wt = header & 0x7
        if fn == 0: break
        if wt == 0:
            v = 0; shift = 0
            while offset < data_len:
                b = data[offset]; offset += 1
                v |= (b & 0x7F) << shift
                if not (b & 0x80): break
                shift += 7
                if shift > 63: break
            result[fn] = v
        elif wt == 2:
            length = 0; shift = 0
            while offset < data_len:
                b = data[offset]; offset += 1
                length |= (b & 0x7F) << shift
                if not (b & 0x80): break
                shift += 7
                if shift > 28: break
            if length > data_len - offset: break
            value = data[offset:offset+length]; offset += length
            try:
                s = value.decode('utf-8')
                if s and all(31 < ord(c) < 127 or ord(c) in (9,10,13) for c in s):
                    result[fn] = s
                else:
                    nested = _decode_proto_manual(value)
                    result[fn] = nested if nested else value.hex()
            except UnicodeDecodeError:
                nested = _decode_proto_manual(value)
                result[fn] = nested if nested else value.hex()
        elif wt == 5: offset += 4
        elif wt == 1: offset += 8
        else: break
    return result

# ═══════════════════════════ MANUAL PROTOBUF ENCODE ═══════════════════════════
def encode_varint(n):
    if n < 0: return b''
    out = bytearray()
    while True:
        b = n & 0x7F; n >>= 7
        if n: b |= 0x80
        out.append(b)
        if not n: break
    return bytes(out)

def build_proto(fields):
    parts = []
    for k, v in fields.items():
        if isinstance(v, dict):
            nested = build_proto(v)
            parts.append(encode_varint((k << 3) | 2) + encode_varint(len(nested)) + nested)
        elif isinstance(v, int):
            parts.append(encode_varint((k << 3) | 0) + encode_varint(v))
        elif isinstance(v, (str, bytes)):
            ev = v.encode() if isinstance(v, str) else v
            parts.append(encode_varint((k << 3) | 2) + encode_varint(len(ev)) + ev)
    return b''.join(parts)

def encrypt_api(plain_hex):
    return AES.new(AES_KEY, AES.MODE_CBC, AES_IV).encrypt(
        pad(bytes.fromhex(plain_hex), AES.block_size)).hex()

def encrypt_api_bytes(plain_bytes):
    return AES.new(AES_KEY, AES.MODE_CBC, AES_IV).encrypt(pad(plain_bytes, AES.block_size))

# ═══════════════════════════ SQUAD PROTOBUF BUILDERS ═══════════════════════════
def _pb_varint(fn, val): return encode_varint((fn << 3) | 0) + encode_varint(val)
def _pb_length(fn, val):
    enc = val.encode('utf-8') if isinstance(val, str) else val
    return encode_varint((fn << 3) | 2) + encode_varint(len(enc)) + enc

def create_proto(fields):
    packet = bytearray()
    for field, value in fields.items():
        if isinstance(field, str): field = int(field)
        if isinstance(value, dict):
            packet.extend(_pb_length(field, bytes(create_proto(value))))
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    packet.extend(_pb_length(field, bytes(create_proto(item))))
                elif isinstance(item, str): packet.extend(_pb_length(field, item))
                elif isinstance(item, (bytes, bytearray)): packet.extend(_pb_length(field, bytes(item)))
                elif isinstance(item, bool): packet.extend(_pb_varint(field, 1 if item else 0))
                elif isinstance(item, int): packet.extend(_pb_varint(field, item))
        elif isinstance(value, bool): packet.extend(_pb_varint(field, 1 if value else 0))
        elif isinstance(value, int): packet.extend(_pb_varint(field, value))
        elif isinstance(value, str): packet.extend(_pb_length(field, value))
        elif isinstance(value, (bytes, bytearray)): packet.extend(_pb_length(field, bytes(value)))
    return bytes(packet)

def create_packet(Pk, N, K, V):
    if isinstance(K, str): K = bytes.fromhex(K) if len(K) == 32 else K.encode()
    if isinstance(V, str): V = bytes.fromhex(V) if len(V) == 32 else V.encode()
    PkEnc = AES.new(K, AES.MODE_CBC, V).encrypt(pad(bytes.fromhex(Pk), 16)).hex()
    L = len(PkEnc) // 2
    hexlen = hex(L)[2:]
    if len(hexlen) % 2 != 0: hexlen = '0' + hexlen
    pad_len = 12 - len(N) - len(hexlen)
    if pad_len < 0: pad_len = 0
    return bytes.fromhex(N + ('0' * pad_len) + hexlen + PkEnc)

# ═══════════ SQUAD PACKETS ═══════════
def _packet_device_tags(account_data: Optional[dict] = None) -> Tuple[str, str]:
    dev = (account_data or {}).get("device_profile") if isinstance(account_data, dict) else None
    if not dev and isinstance(account_data, dict):
        uid_k = account_data.get("auth_uid") or account_data.get("account_id")
        if uid_k:
            dev = get_device_for_account(str(uid_k))
    analytics_uid = (dev or {}).get("analytics_uid") or "a_6534489873065906362"
    team_hash = (dev or {}).get("team_hash_8") or "374f5219"
    return str(analytics_uid), str(team_hash)

def create_team(key, iv, game_version="1.132.9", region="ID", account_data=None, team_mode_code=123):
    analytics_uid, team_hash = _packet_device_tags(account_data)
    fields = {
        1: 1, 2: {2: bytes.fromhex("01"), 3: 1, 4: 3, 5: "en",
            8: {1: "IDC3", 2: int(team_mode_code), 3: region}, 9: 1,
            10: bytes.fromhex("01090a0b1219202729"), 11: 2, 13: 1,
            14: {1: "08FBA33B4BABE2790205390333330000009700050092005F72697EB2134DCBB2467625142201040e38e848dc0e748c3f6aa04d81000000ff1113090dcacfa16d",
                 2: 478, 3: "7e585d55", 4: "y[Z]", 6: 12, 7: "15686677735a7506101c",
                 8: str(game_version), 9: 3, 10: 1, 11: "03626253513637754174"},
            19: 329, 21: bytes.fromhex(f"{team_hash}55" if len(team_hash) == 8 else "374f521955"), 24: {1: 21},
            27: analytics_uid}}
    return create_packet(create_proto(fields).hex(), "0515", key, iv)

def team_fresh(account_id, key, iv):
    return create_packet(create_proto({1: 72, 2: {1: int(account_id)}}).hex(), "0515", key, iv)

def invite_player_in_team(target_uid, key, iv, region="ID"):
    return create_packet(create_proto({1: 2, 2: {1: int(target_uid), 2: region, 4: 1}}).hex(),
                         "0515", key, iv)

def accept_team_invite(target_uid, group_id, key, iv, region="BD", game_version="1.132.9",
                       account_data=None, idc_tag="IDC3", lobby_code=107):
    analytics_uid, team_hash = _packet_device_tags(account_data)
    reg = str(region or "BD").upper()
    pkt_prefix = "0514" if reg == "IND" else "0515"
    fields = {1: 4, 2: {1: int(target_uid), 3: int(target_uid),
        4: bytes.fromhex("0107090a0b120f19202729"), 8: 1,
        9: {1: "08FBA33B0522052002041B0222220007000C00010004000547E265AE1080779546762514110104076fa2e8770e748c3f6a68ed75000000ff08080500cacfa16d",
            2: 235, 3: {14: 80, 11: 86}, 4: "{Y\\R", 6: 13, 7: {2: 4},
            8: str(game_version or "1.132.9"), 9: 2, 10: 1, 11: "0362625351"},
        10: str(group_id),
        11: {"1": str(idc_tag or "IDC3"), "2": int(lobby_code or 107), "3": reg},
        13: "en", 16: team_hash,
        20: {1: 21}, 23: analytics_uid,
        24: "https://dl-sg-production.freefiremobile.com/",
        27: {1: 2, 2: 4}}}
    return create_packet(create_proto(fields).hex(), pkt_prefix, key, iv)

def start_match_team(account_id, key, iv, region="ID", match_mode_code=410, custom_hex=""):
    if custom_hex and isinstance(custom_hex, str) and custom_hex.startswith("0809"):
        try:
            bytes.fromhex(custom_hex)
            return create_packet(custom_hex, "0515", key, iv)
        except Exception:
            pass
    fields = {1: 9, 2: {1: int(account_id), 7: {1: "IDC3", 2: int(match_mode_code), 3: region}}}
    return create_packet(create_proto(fields).hex(), "0515", key, iv)

def ready_for_game(uid, key, iv):
    return create_packet(create_proto({1: 15, 2: {1: int(uid), 2: 1}}).hex(), "0519", key, iv)

# ═══════════════════════════ MAJORLOGIN / GETLOGIN ═══════════════════════════
async def build_majorlogin_payload(open_id, access_token, platform, client_version, dev, region="ID"):
    try:
        dev = dev or _generate_new_device()
        sfp = rotate_session_fingerprint(dev)
        reg = str(region).upper() if region else "ID"
        carrier = str(dev.get("carrier", "Grameenphone" if reg == "BD" else "Telkomsel"))
        outer_tok = str(dev.get("apk_outer_token") or "6Cw028g_ld-8Z0z2qhrOLA==")
        inner_tok = str(dev.get("apk_inner_token") or "i3wiaEmpx8CbiRVhUMx_ag==")
        ext_total = str(dev.get("storage_ext_total") or "109278")
        ext_avail = str(dev.get("storage_ext_avail") or "55402")
        int_avail = str(dev.get("storage_int_avail") or "868")
        disk_avail = str(dev.get("storage_disk_avail") or "55927")
        p = {
            3: str(datetime.now())[:-7], 4: "free fire", 5: "1",
            7: str(client_version) if client_version else "1.132.8",
            8: str(dev.get("system_software", "Android OS 14 / API-34")),
            9: "Handheld", 10: carrier, 11: "CarrierDataNetwork",
            12: str(dev.get("screen_width", 1639)),
            13: str(dev.get("screen_height", 720)),
            14: str(dev.get("screen_dpi", 320)),
            15: str(dev.get("processor_details", "ARM64 FP ASIMD AES | 2000 | 8")),
            16: str(dev.get("memory", 5653)),
            17: str(dev.get("gpu_renderer", "Mali-G52 MC2")),
            18: str(dev.get("gl_ver", "OpenGL ES 3.2 v1.r49p1-03bet0")),
            19: str(dev.get("unique_device_id", f"Google|{uuid.uuid4()}")),
            20: sfp["client_ip"],
            21: "en", 22: str(open_id), 23: str(platform), 24: "Handheld",
            25: str(dev.get("brand", dev.get("model", "Xiaomi"))), 26: reg,
            29: str(access_token), 30: "1", 41: carrier, 42: "4G",
            57: "7428b253defc164018c604a1ebbfebdf", 60: ext_total, 61: ext_avail,
            62: int_avail, 64: disk_avail, 65: ext_total, 66: disk_avail, 67: ext_total,
            73: 2,
            74: f"/data/app/~~{outer_tok}/com.dts.freefireth-{inner_tok}/lib/arm64",
            76: 1,
            77: f"b8e0cd5e295eee42f5860d3c86e483dd|/data/app/~~{outer_tok}/com.dts.freefireth-{inner_tok}/base.apk",
            78: 6, 79: 1, 81: "32", 83: "2019121229", 85: 3,
            86: "OpenGLES2", 87: 3071, 88: 4,
            89: sfp["loading_time_1"], 92: sfp["loading_time_2"], 93: "3rd_party",
            94: "KqsHTyb7yHjsAiyNWUUZa0DSOD6U0AhDQ76smAo1WeHHHpSmJ8KMRyRrxb2ttgJqO9YOqO/K6AORAvDMAX/qBS8+JahIkrM7kHfzlfULbgRAoZ9r",
            95: "111207", 96: "{\"cur_rate\":[60,90,120],\"support_etc2\":true}", 97: "1",
            98: "1", 99: str(platform), 100: str(platform),
            102: sfp["session_hex_102"],
            103: "1", 104: sfp["session_metric_104"], 105: "1",
            106: "https://dl.gmc.freefiremobile.com/live/ABHotUpdates/|211c933168f55902c7dfbfd8c4e2957d",
            107: "1.3fb8adbf45f44ce9",
        }
        return encrypt_api_bytes(build_proto(p))
    except Exception as e:
        print_error(f"build_majorlogin_payload: {e}"); return None

async def send_majorlogin(data, release_version, server_url, proxy_url=None):
    try:
        url = f"{server_url}MajorLogin" if server_url.endswith('/') else f"{server_url}/MajorLogin"
        hdrs = headers.copy(); hdrs["ReleaseVersion"] = str(release_version)
        if proxy_url:
            async with create_httpx_client(proxy_url=proxy_url, timeout=12.0) as px_client:
                r = await px_client.post(url, headers=hdrs, data=data)
        else:
            r = await client.post(url, headers=hdrs, data=data)
        if r.status_code != 200:
            print_error(f"[MAJORLOGIN] HTTP {r.status_code}"); return None
        c = r.content
        if len(c) < 40: return None
        for off in [0, 64] + list(range(128)):
            try:
                m = thunderFF_pb2.MajorLoginRes(); m.ParseFromString(c[off:])
                if m.region and m.token: return m
            except Exception: continue
        return None
    except Exception as e:
        print_error(f"[MAJORLOGIN] {e}"); return None

async def send_getlogin(data, base_url, token, release_version, proxy_url=None):
    try:
        url = f"{base_url.rstrip('/')}/GetLoginData"
        hdrs = headers.copy()
        hdrs["ReleaseVersion"] = release_version
        hdrs['Authorization'] = f"Bearer {token}"
        hdrs['Host'] = "clientbp.ppmainecoonghj.com"
        if proxy_url:
            async with create_httpx_client(proxy_url=proxy_url, timeout=12.0) as px_client:
                r = await px_client.post(url, headers=hdrs, data=data)
        else:
            r = await client.post(url, headers=hdrs, data=data)
        if r.status_code != 200: return None
        c = r.content
        rp = thunderFF_pb2.GetLoginDataRes()
        ok = False
        try:
            rp.ParseFromString(c)
            if rp.functional_addrs or rp.informational_addrs: ok = True
        except Exception: pass
        if not ok:
            for off in range(min(128, len(c))):
                try:
                    cand = thunderFF_pb2.GetLoginDataRes(); cand.ParseFromString(c[off:])
                    if cand.functional_addrs or cand.informational_addrs:
                        rp = cand; break
                except Exception: continue
        dd = {}
        try:
            parsed = Parser().parse(c.hex())
            dd = await parse_results(parsed)
        except Exception: pass
        return rp, dd
    except Exception: return None

async def get_player_personal_show(target_uid, token, base_url, release_version, proxy_url=None):
    try:
        url = f"{base_url.rstrip('/')}/GetPlayerPersonalShow"
        payload = encrypt_api_bytes(create_proto({"1": int(target_uid)}))
        host_hdr = base_url.replace("https://", "").replace("http://", "").split("/")[0] or "clientbp.ppmainecoonghj.com"
        hdrs = {
            "authorization": f"Bearer {token}",
            "host": host_hdr,
            "x-ga": "v1 1",
            "content-type": "application/x-www-form-urlencoded",
            "releaseversion": str(release_version),
            "user-agent": "UnityPlayer/2022.3.47f1",
            "accept": "*/*",
            "x-unity-version": "2022.3.47f1",
        }
        if proxy_url:
            async with create_httpx_client(proxy_url=proxy_url, timeout=10.0) as px_client:
                r = await px_client.post(url, headers=hdrs, content=payload)
        else:
            r = await client.post(url, headers=hdrs, content=payload, timeout=10.0)
        if r.status_code != 200:
            return None
        return parse_personal_show_profile(r.content, _decode_proto_manual, decode_protobuf_dict_safe)
    except Exception:
        return None

# ═══════════════════════════ HTTP PING ═══════════════════════════
async def send_ping(account_id, token, release_version):
    try:
        try: acc = int(account_id)
        except Exception: acc = 0
        now_ms = int(time.time() * 1000)
        payload = struct.pack("<Q", acc & 0xFFFFFFFFFFFFFFFF) + struct.pack("<Q", now_ms & 0xFFFFFFFFFFFFFFFF)
        req_id = secrets.token_urlsafe(18)[:22]
        hdrs = {
            'accept': '*/*', 'accept-encoding': 'deflate, gzip',
            'authorization': f'Bearer {token}',
            'content-type': 'application/x-www-form-urlencoded',
            'releaseversion': release_version,
            'user-agent': 'UnityPlayer/2018.4.12f1',
            'x-ga': 'v1 1', 'x-ga-sv': str(int(time.time())),
            'x-railway-edge': 'sin1', 'x-railway-request-id': req_id,
            'x-real-ip': PING_REAL_IP, 'x-request-start': str(now_ms),
            'x-unity-version': '2018.4.12f1',
        }
        r = await client.post(PING_URL, headers=hdrs, content=payload, timeout=PING_TIMEOUT)
        return r.status_code == 200
    except Exception: return False

async def ping_worker(account_id, token, release_version, region="ID"):
    if not ENABLE_HTTP_PING: return
    uid_str = str(account_id); ok_count = 0; fails = 0
    try:
        await asyncio.sleep(5.0 + random.uniform(0, 2.0))
        while True:
            ok = await send_ping(uid_str, token, release_version)
            if ok:
                ok_count += 1; fails = 0
                if ok_count % 10 == 0: print_info(f"[PING] {uid_str} OK total={ok_count}")
            else:
                fails += 1
                if fails <= 3: print_warning(f"[PING] {uid_str} fail #{fails}")
            await asyncio.sleep(max(5.0, PING_INTERVAL + random.uniform(-3.0, 3.0)))
    except asyncio.CancelledError: pass
    finally: print_info(f"[PING] Stopped {uid_str} OK={ok_count}")

# ═══════════════════════════ TCP STARTUP ═══════════════════════════
async def build_tcp_startup_packet(account_id, token, server_time, key, iv, region="ID", typ='OnLine'):
    uid_hex = f"{int(account_id):016x}"
    ts_hex = f"{int(server_time):08x}"
    enc = (await aes_encrypt(token.encode(), key, iv)).hex()
    enc_len = f"{len(enc)//2:08x}"
    reg = str(region).upper() if region else "ID"
    if typ == 'OnLine':
        pfx = '7119' if reg == 'ID' else ('7114' if reg == 'IND' else '7115')
        return f"{pfx}{uid_hex}{ts_hex}00000000{enc_len}{enc}"
    pfx = '9219' if reg == 'ID' else ('9214' if reg == 'IND' else '9215')
    return f"{pfx}{uid_hex}{ts_hex}{enc_len}{enc}"

async def send_keep_alive(region="ID"):
    try:
        reg = str(region).upper() if region else "ID"
        return bytes.fromhex("0219" if reg == "ID" else ("0214" if reg == "IND" else "0215"))
    except Exception:
        return bytes.fromhex("0219")

# ═══════════════════════════ MATCH SEARCH PACKETS ═══════════════════════════
BR_HEX = (
    "080112800a0a010110013a110a044944433110aa011a064555524f50453a100a044944433210311a064555524f5045"
    "40014a0801090a0b1219202758016291090a80013038384638324246303241393637363730323031303130303030"
    "30303030303030303031363030303130303135303030323232463937454545304630303030303034363736323531"
    "34303030303030303030303030303030303030303030303030303030303030303030303030306666303030303030"
    "3030636163666131366410241afb02735d5e571400024a775d45414d1a041b1c001f11010449715f4243481a001e"
    "1d071c1703004b1a4066785c524570735c51486775421b5c5a4c07504042685a63610816054e19025e7519600147"
    "7c015165406370195f5547404e4550640103020f1304064863754268676c755f65576e40467e5f0a417a4701026d"
    "675d6e73670b1108495a4c6a0b78470b740065645e525a057258425f584a447d4e6759440c11044e7c596d7f4b62"
    "5f7d04055a47505c4e1d6b5b4107447d7201057d7f0f14084e430457674f7e517d72015172415d027473577c4d61"
    "5f79535256780911030f4d5e027a797f614165067806505d53777750475e75064257076500460817014e741e7e50"
    "78487e7a7c465e7669767153497064605a7376677773550d160148037e18675966787f4c42607a645f577e7b44"
    "1b460776026b18685d0b110205490060020f70676175654674706671797f41067346677c4e06585e780f15074c57"
    "047b40517075415f6364027259674b5b0166407f7340600407770a22047a5d5c52300b3a0a167305067162727516"
    "134208312e3133302e3232480350015ae90403626253513635686e556f4e36416456324b796f566c636f47777648"
    "4f624e56526c4d727073504b4f43654177616848494176795556497273743752737149734a7a786b324752526837"
    "7a2f637664626d504f6a73552f79626d38547a4c69586d2f474351696d494b53486833447955726f39515152756c"
    "34545350626d6d624b7949565937545671577059455372323646572f59624578507338514f706d317372785455736c"
    "30796a434144444d4f34616a654b615753366361496c554b4963797a494e396d52516f715277687939797257476d"
    "337a644345337a6a61436f492f5a585233656f65365a42647a64677654636b6b665733356e4d4c6a6a56507256"
    "4b6433523172756174394e50514150724a5546627859696c4c5a3859707336654d5447666b6649793574666a526c"
    "314d4648706b51774c6373374439656378566c41636f374e664f6d2b30654756466c443474447870677138553359"
    "5973587645384842502f70666c767a737138316a32524f4d7857437556445442492f684735625462773166456e42"
    "49725162762b636144775147696f74554e316d4c4b77734379456f4766706746614251457645672b736a764c4c78"
    "704743334c304a5344532f74526169504354553344374e6249306547516651622f5a466f4c36455630775a324d6f"
    "583932414c572f5049752f56634663584e70596b356f7966326151416a536971486a2f363276354843644f525551"
    "303578754e6171795251625653704654303137655237675255636b4966366c6f447476342b514e4a4670766d7475"
    "7077707774396a5a5974437a4b56743657726d6e36785837706658456251555434684f3758a201050803108703a2"
    "01050804108103a20105080510c001a20105081d10cc01a2010408161078a20105080e10af01a201020815"
)

async def start_game_battle_royale(region, client_version, writer, key, iv, custom_hex="", mode_label="BR"):
    raw_hex = custom_hex if (custom_hex and not custom_hex.startswith("0809")) else BR_HEX
    packet = bytes.fromhex(raw_hex)
    try:
        proto = StartMatch_pb2.StartUDPMatch(); proto.ParseFromString(packet)
        if hasattr(proto.main, 'region_list') and len(proto.main.region_list) > 0:
            proto.main.region_list[0].region = region
            if len(proto.main.region_list) > 1: proto.main.region_list[1].region = region
        if hasattr(proto.main, 'client_version'):
            proto.main.client_version.remote_version = client_version
        packet = proto.SerializeToString()
    except Exception: pass
    enc = (await aes_encrypt(packet, key, iv)).hex()
    plen = len(enc) // 2
    hl = hex(plen)[2:]
    hl = hl if len(hl) > 1 else "0" + hl
    reg = str(region).upper() if region else "BD"
    pfx = "031500" if reg == "ID" else ("031400" if reg == "IND" else "031500")
    final = pfx + "0" * (6 - len(hl)) + hl + enc
    writer.write(bytes.fromhex(final)); await writer.drain()
    print_info(f"[{mode_label}] search sent ({plen}B) R={reg}")

# ═══════════════════════════ UDP HELPERS ═══════════════════════════
async def has_ssan_zig(n):
    z = (n << 1) & 0xFFFFFFFFFFFFFFFF
    out = bytearray()
    while z >= 0x80: out.append((z & 0x7F) | 0x80); z >>= 7
    out.append(z); return bytes(out)

async def uleb_encode(n):
    out = bytearray()
    while True:
        b = n & 0x7F; n >>= 7
        if n: b |= 0x80
        out.append(b)
        if not n: break
    return bytes(out)

async def zigzag_encode_signed(n):
    try: n = int(n)
    except Exception: n = 0
    zz = (n << 1) ^ (n >> 63)
    if zz < 0: zz = -zz
    out = bytearray()
    while True:
        b = zz & 0x7F; zz >>= 7
        if zz: b |= 0x80
        out.append(b)
        if not zz: break
    return bytes(out)

async def tea_enc(v0, v1, k0, k1, k2, k3):
    s = 0
    for _ in range(_ROUNDS):
        s = (s + _DELTA) & 0xFFFFFFFF
        v0 = (v0 + (((((v1<<4)&0xFFFFFFFF)+k0)&0xFFFFFFFF ^ ((v1+s)&0xFFFFFFFF) ^ (((v1>>5)+k1)&0xFFFFFFFF)))) & 0xFFFFFFFF
        v1 = (v1 + (((((v0<<4)&0xFFFFFFFF)+k2)&0xFFFFFFFF ^ ((v0+s)&0xFFFFFFFF) ^ (((v0>>5)+k3)&0xFFFFFFFF)))) & 0xFFFFFFFF
    return v0, v1

async def tea_dec(v0, v1, k0, k1, k2, k3):
    s = (_DELTA * _ROUNDS) & 0xFFFFFFFF
    for _ in range(_ROUNDS):
        v1 = (v1 - (((((v0<<4)&0xFFFFFFFF)+k2)&0xFFFFFFFF ^ ((v0+s)&0xFFFFFFFF) ^ (((v0>>5)+k3)&0xFFFFFFFF)))) & 0xFFFFFFFF
        v0 = (v0 - (((((v1<<4)&0xFFFFFFFF)+k0)&0xFFFFFFFF ^ ((v1+s)&0xFFFFFFFF) ^ (((v1>>5)+k1)&0xFFFFFFFF)))) & 0xFFFFFFFF
        s = (s - _DELTA) & 0xFFFFFFFF
    return v0, v1

async def tea_cbc_encrypt(padded, key_bytes):
    k0,k1,k2,k3 = (struct.unpack_from("<I", key_bytes, o)[0] for o in (0,4,8,12))
    out = bytearray(len(padded)); pc = bytearray(8); pi = bytearray(8)
    for i in range(0, len(padded), 8):
        x = bytearray(8)
        for j in range(8): x[j] = padded[i+j] ^ pc[j]
        e0,e1 = await tea_enc(struct.unpack_from("<I", x, 0)[0],
                              struct.unpack_from("<I", x, 4)[0], k0,k1,k2,k3)
        enc = bytearray(8)
        struct.pack_into("<I", enc, 0, e0); struct.pack_into("<I", enc, 4, e1)
        for j in range(8): out[i+j] = enc[j] ^ pi[j]
        pc[:] = out[i:i+8]; pi[:] = x
    return bytes(out)

async def tea_cbc_decrypt(body, key_bytes):
    k0,k1,k2,k3 = (struct.unpack_from("<I", key_bytes, o)[0] for o in (0,4,8,12))
    out = bytearray(len(body)); pi = bytearray(8); pc = bytearray(8)
    x = bytearray(8); dec = bytearray(8)
    for i in range(0, len(body), 8):
        for j in range(8): x[j] = body[i+j] ^ pi[j]
        d0,d1 = await tea_dec(struct.unpack_from("<I", x, 0)[0],
                              struct.unpack_from("<I", x, 4)[0], k0,k1,k2,k3)
        struct.pack_into("<I", dec, 0, d0); struct.pack_into("<I", dec, 4, d1)
        for j in range(8): out[i+j] = dec[j] ^ pc[j]
        pc[:] = body[i:i+8]; pi[:] = dec
    return bytes(out)

async def build_padded(content):
    pad_len = (8 - (len(content) + 10) % 8) % 8
    return bytes([pad_len, 0, 0]) + b"\x00" * pad_len + content + b"\x00" * 7

async def encode_header(layout, so, cmd, oid, flags, length, k, v80):
    out = bytearray()
    for code in layout:
        val = {0:so, 1:cmd, 2:oid, 3:flags, 4:length}[code]
        if _FIELD_SIZES[code] == 1: out.append((val & 0xFF) ^ k)
        else:
            v = ((val & 0xFFFF) ^ v80) & 0xFFFF
            out.append(v & 0xFF); out.append((v >> 8) & 0xFF)
    return bytes(out)

async def crc7_buff(crc, buf):
    c = crc & 0x7F
    for b in buf: c = CRC7_TABLE[((2*(c & 0xFF)) ^ (b & 0xFF)) & 0xFF] & 0x7F
    return c & 0x7F

async def sv_frame(msg_key, layout, so, cmd, oid, flags, content, key, encrypted=True):
    k = key[0]; v80 = ((k << 8) | k) & 0xFFFF
    body = await tea_cbc_encrypt(await build_padded(content), key) if encrypted else content
    hdr = bytearray([msg_key, 0]) + await encode_header(layout, so, cmd, oid, flags, len(body), k, v80)
    pkt = bytearray(hdr + body)
    pkt[1] = await crc7_buff(0, bytes(pkt[2:])) & 0x7F
    return bytes(pkt)

async def build_packet(msg_key, layout, so, cmd, oid, flags, content, key, encrypted=True):
    k = key[0]; v80 = ((k << 8) | k) & 0xFFFF
    body = await tea_cbc_encrypt(await build_padded(content), key) if encrypted else content
    hdr = bytearray([msg_key, 0])
    for code in layout:
        val = {0:so, 1:cmd, 2:oid, 3:flags, 4:len(body)}[code]
        if _FIELD_SIZES[code] == 1: hdr.append((val & 0xFF) ^ k)
        else:
            v = ((val & 0xFFFF) ^ v80) & 0xFFFF
            hdr.append(v & 0xFF); hdr.append((v >> 8) & 0xFF)
    pkt = bytearray(hdr + body)
    pkt[1] = await crc7_buff(0, bytes(pkt[2:])) & 0x7F
    return bytes(pkt)

async def layouts_from_mask(mask):
    ru = [int(c) for c in str(mask).strip()]
    nr = [c for c in ru if c != 2]
    return ru, nr

async def build_hello_packet(text, key, layout):
    data = text.encode("utf-8")
    if len(data) > 25: raise ValueError("too long")
    content = b"\x10\x00\x00\x00" + data + b"\x00" * (29 - 4 - len(data))
    k = key[0] if key else 10
    v80 = ((k << 8) | k) & 0xFFFF
    layout = [int(c) for c in str(layout).strip()] if isinstance(layout, str) else list(layout)
    padded = await build_padded(content)
    enc_body = await tea_cbc_encrypt(padded, key)
    hdr = await encode_header(layout, 1, 1, 0, 1, len(enc_body), k, v80)
    pkt = bytearray([0x63, 0x00]) + hdr + enc_body
    pkt[1] = await crc7_buff(0, pkt[2:]) & 0x7F
    return bytes(pkt).hex()

async def classify(frame):
    cmd = frame["cmd"]
    name = MESSAGE_ID_TO_NAME.get(cmd, f"UNKNOWN_{cmd}")
    if name == "UDP_HELLO": return "HELLO"
    if name == "UDP_ACK": return "ACK"
    if name == "UDP_PING": return "PING"
    if name == "RUDP_JOIN_MATCH": return "JOIN_MATCH"
    if name.startswith("RUDP_"): return name
    if name.startswith("UDP_"): return name
    return "DATA"

async def reply_for(frame, key, mask, ack_key=0x68, ping_key=0x6D, hello_key=0x5B, ack_style="short"):
    _, nr = await layouts_from_mask(mask)
    typ = await classify(frame)
    if typ == "HELLO":
        if ack_style == "echo":
            content = frame["content"] if frame["content"] else b"\x10\x00\x00\x00"
            return typ, await build_packet(hello_key, nr, 1, 1, None, 1, content, key)
        return typ, await build_packet(ack_key, nr, 0, 2, None, 1, b"\x01\x00", key)
    if typ == "ACK":
        content = frame["content"] if frame["content"] else b"\x01\x00"
        return typ, await build_packet(ack_key, nr, 0, 2, None, 1, content, key)
    if typ == "PING":
        c = frame["content"]
        counter = c[:4] if len(c) >= 4 else c
        return typ, await build_packet(ping_key, nr, 0, 3, None, 0, counter + b"\x00\x00\x00", key, encrypted=False)
    if typ == "JOIN_MATCH":
        return typ, await build_packet(ack_key, nr, 0, 2, None, 1, b"\x02\x00", key)
    return typ, None

async def keepalive_ping(sock, ip, port, key_bytes, mask, stop_event):
    nr = (await layouts_from_mask(mask))[1]
    ping_keys = [0x66, 0x6D, 0x69, 0x6C, 0x6B, 0x6E, 0x6F, 0x70]
    loop = asyncio.get_event_loop(); i = 0
    while not stop_event.is_set():
        pk = ping_keys[i % len(ping_keys)]
        counter = int(time.time() * 1000) & 0xFFFFFFFF
        pkt = await build_packet(pk, nr, 0, 3, None, 0, struct.pack("<I", counter) + b"\x00\x00\x00",
                                 key_bytes, encrypted=False)
        try: await loop.sock_sendto(sock, pkt, (ip, port))
        except Exception: pass
        i += 1
        try: await asyncio.wait_for(stop_event.wait(), timeout=bypass_packet_jitter(3.0, 0.4))
        except asyncio.TimeoutError: pass

async def try_header(buf, layout, k, v80):
    off = 2; out = {}
    for code in layout:
        size = _FIELD_SIZES[code]
        if off + size > len(buf): return None
        out[_FIELD_NAMES[code]] = ((buf[off] ^ k) if size == 1
                                    else ((buf[off] | (buf[off+1] << 8)) ^ v80) & 0xFFFF)
        off += size
    out["headerLen"] = off
    return out

async def oicq_unpad(padded):
    if not padded or len(padded) < 8: return None
    if not all(padded[-1-i] == 0 for i in range(7)): return None
    pad_len = padded[0] & 0x07
    s = 3 + pad_len; e = len(padded) - 7
    return padded[s:e] if s < e else b""

async def decode_packet(packet, key, mask=None):
    data = bytes(packet) if isinstance(packet, bytes) else bytes.fromhex(packet)
    if len(data) < 8: return None
    k = key[0]; v80 = ((k << 8) | k) & 0xFFFF
    crc_ok = (data[1] & 0x7F) == await crc7_buff(0, data[2:])
    candidates = []
    if mask:
        ru, nr = await layouts_from_mask(mask)
        layouts = [("RUDP", ru), ("nonRUDP", nr)]
    else:
        layouts = [("RUDP", list(p)) for p in itertools.permutations([0,1,2,3,4])]
        layouts += [("nonRUDP", list(p)) for p in itertools.permutations([0,1,3,4])]
    for kind, layout in layouts:
        f = await try_header(data, layout, k, v80)
        if not f: continue
        if f["flags"] > 7 or f["sendOption"] > 7: continue
        if f["length"] != len(data) - f["headerLen"]: continue
        body = data[f["headerLen"]:f["headerLen"]+f["length"]]
        content = None
        if f["flags"] & 1:
            if len(body) < 8 or len(body) % 8 != 0: continue
            padded = await tea_cbc_decrypt(body, key)
            content = await oicq_unpad(padded)
            if content is None: continue
        else: content = body
        score = (1 if crc_ok else 0) + (1 if content is not None else 0)
        candidates.append({"kind":kind, "layout":layout, "headerLen":f["headerLen"],
            "msgKey":data[0], "cmd":f["cmd"], "flags":f["flags"],
            "sendOption":f["sendOption"], "orderId":f.get("orderId"),
            "length":f["length"], "content":content, "crcOk":crc_ok,
            "score":score, "total":len(data)})
    if not candidates: return None
    candidates.sort(key=lambda c: c["score"], reverse=True)
    return candidates[0]

async def build_match_startup_packets(token, udp_key, match_code, account_id, block_val,
                                      server_ip="", region="ID", client_version="1.132.6",
                                      client_version_code="2019121229", access_token="",
                                      mode_id=BR_MODE_ID, map_id=BR_MAP_ID):
    token = token.strip()
    udp_key = bytes.fromhex(udp_key)
    match_code = [int(ch) for ch in str(match_code).strip()]
    thunder_jwt = token[:660] if len(token) > 660 else token
    sharma_jwt = token[660:] if len(token) > 660 else ""
    eth = thunder_jwt.encode() if isinstance(thunder_jwt, str) else thunder_jwt
    esh = sharma_jwt.encode() if isinstance(sharma_jwt, str) else sharma_jwt
    garena420 = await has_ssan_zig(len(eth)) + eth
    reg = str(region).upper() if region else "ID"
    csoversea_block = bytes.fromhex(
        "ca0163736f7665727365612e7374726f6e67686f6c642e66726565666972656d6f62696c652e636f6d"
        "3b302e302e302e303b33342e3132362e37362e34353b33342e38372e3137372e31343b33342e38372e"
        "3137302e3233303b33352e3138352e3138332e35370000000000000100000000000000000000000001"
        "00000800000100000000000100a8a2d7bebd8d8bdf110200")
    mid = bytes.fromhex('0000000001000102030101') + await has_ssan_zig(len(reg)) + reg.encode()
    mid += bytes.fromhex('0001030003000004')
    mid += await has_ssan_zig(len(client_version)) + client_version.encode()
    mid += await has_ssan_zig(len(client_version_code)) + client_version_code.encode()
    mid += csoversea_block
    clean_ip = server_ip.split(':')[0] if server_ip else "0.0.0.0"
    mid += await has_ssan_zig(len(clean_ip)) + clean_ip.encode()
    if access_token:
        clean_acc = access_token.strip()
        mid += await has_ssan_zig(len(clean_acc)) + clean_acc.encode()
    mid += await has_ssan_zig(len(esh)) + esh
    tg = (await uleb_encode(int(account_id)) + await uleb_encode(int(block_val)) +
          await uleb_encode(1) + await uleb_encode(int(mode_id)) +
          await uleb_encode(int(block_val)) + await uleb_encode(int(map_id)) + mid)
    process = await sv_frame(0x5E, match_code, 2, 447, 0, 1, garena420, udp_key)
    loading = await sv_frame(0x5A, match_code, 2, 448, 1, 1, tg, udp_key)
    return process.hex(), loading.hex()

# ═══════════════════════════ MOVEMENT 2001 ═══════════════════════════
async def build_movement_packet_2001(key_bytes, msg_key, player_state, x, y, z,
                                     tick, counter, move_state, account_uid,
                                     room_code, phase="arena"):
    if phase == "game":
        TAIL = (b"\x00"*7 + b"\x93\xca\xd5\xf9\x0b" + b"\x8e\xfe\xfc\xf7\x0b"
                + b"\xf4\xe0\xfe\xf7\x03" + b"\x00\x00")
    else:
        TAIL = (b"\x00"*7 + b"\xbd\xb6\xe1\xf3\x03" + b"\x00"
                + b"\xc4\xb6\xe1\xfb\x0b" + b"\x00\x00")
    body = bytearray()
    body += await uleb_encode(int(account_uid))
    body += await uleb_encode(int(player_state))
    body += await zigzag_encode_signed(int(x))
    body += await zigzag_encode_signed(int(y))
    body += await zigzag_encode_signed(int(z))
    body += b"\x00"
    body += await uleb_encode(int(move_state))
    body += TAIL
    body += await uleb_encode(int(tick))
    body += b"\x00\x00\x00"
    body += await uleb_encode(int(counter))
    body = bytes(body)
    k = key_bytes[0]; v80 = ((k << 8) | k) & 0xFFFF
    h = bytearray()
    h.append(msg_key & 0xFF); h.append(0x00); h.append(0x00 ^ k)
    h += ((2001 ^ v80) & 0xFFFF).to_bytes(2, "little")
    h += ((len(body) ^ v80) & 0xFFFF).to_bytes(2, "little")
    h.append(0x00 ^ k)
    h[1] = (await crc7_buff(0, bytes(h[2:]) + body)) & 0x7F
    return bytes(h) + body

class MovementTracker:
    PLAYER_STATE = {"idle":0, "walk":1, "run":2, "sprint":3, "jump":4, "crouch":5, "prone":6}
    def __init__(self, pattern="circle", radius=180):
        self.pattern = pattern; self.radius = int(radius)
        self.tick = 0; self.counter = 0
        self.angle = random.uniform(0, 6.2832)
        self.speed_multiplier = 1.0; self.dir_flip = 1
        self._next_speed_roll = time.time()
        self.state = "walk"; self.state_start = time.time()
        self.state_duration = random.uniform(2.0, 4.0)
        self._roll_new_speed()
    def _roll_new_speed(self):
        try:
            lo, hi = float(MOVEMENT_SPEED_MIN), float(MOVEMENT_SPEED_MAX)
            if hi < lo: lo, hi = hi, lo
            self.speed_multiplier = round(random.uniform(lo, hi), 2)
        except Exception: self.speed_multiplier = 1.0
        self._next_speed_roll = time.time() + MOVEMENT_UPDATE_SPEED_EVERY
    def _pick_next_state(self):
        r = random.random()
        ci = MOVEMENT_STATE_IDLE_CHANCE
        cw = ci + MOVEMENT_STATE_WALK_CHANCE
        cr = cw + MOVEMENT_STATE_RUN_CHANCE
        cs = cr + MOVEMENT_STATE_SPRINT_CHANCE
        cj = cs + MOVEMENT_STATE_JUMP_CHANCE
        cc = cj + MOVEMENT_STATE_CROUCH_CHANCE
        if r < ci: return "idle", random.uniform(0.6, 1.6)
        elif r < cw: return "walk", random.uniform(1.6, 3.0)
        elif r < cr: return "run", random.uniform(2.0, 4.0)
        elif r < cs: return "sprint", random.uniform(1.2, 2.5)
        elif r < cj: return "jump", random.uniform(0.35, 0.65)
        elif r < cc: return "crouch", random.uniform(1.2, 2.5)
        else: return "prone", random.uniform(1.5, 3.5)
    def _generate_movement(self):
        p = (self.pattern or "circle").lower()
        x = y = z = 0; ms = 0
        if p == "circle":
            self.angle += 0.35 * self.dir_flip
            if self.angle > 6.2832: self.angle -= 6.2832
            elif self.angle < 0: self.angle += 6.2832
            x = int(self.radius * random.uniform(0.9, 1.1) * (1.0 if self.angle % 3.14 < 1.57 else -1.0))
            y = int(self.radius * random.uniform(0.4, 0.6))
            z = int(self.radius * random.uniform(0.9, 1.1) * (1.0 if self.angle % 6.28 < 3.14 else -1.0))
            ms = 0x0F
        else:
            x = random.randint(-self.radius, self.radius)
            y = random.randint(-40, 40)
            z = random.randint(-self.radius, self.radius)
            ms = random.choice([0x01, 0x02, 0x04, 0x08, 0x0F])
        return x, y, z, ms
    def next(self):
        now = time.time()
        if now >= self._next_speed_roll: self._roll_new_speed()
        if now - self.state_start > self.state_duration:
            old = self.state
            self.state, self.state_duration = self._pick_next_state()
            self.state_start = now
            if old != self.state:
                print_info(f"[MOVE] {old} -> {self.state} ({self.state_duration:.2f}s)")
        self.tick = (self.tick + 1) & 0xFFFFFFFF
        self.counter = (self.counter + 1) & 0xFFFFFFFF
        ps = self.PLAYER_STATE.get(self.state, 1)
        if self.state in ("idle", "crouch", "prone"): x = y = z = 0; move_state = 0
        else: x, y, z, move_state = self._generate_movement()
        return ps, x, y, z, move_state, self.tick, self.counter, self.speed_multiplier, self.state

async def movement_worker(sock, ip, port, udp_key_bytes, match_code, account_id, stop_event, match_index):
    loop = asyncio.get_event_loop(); addr = (ip, port)
    tracker = MovementTracker(pattern=MOVEMENT_PATTERN, radius=MOVEMENT_RADIUS)
    sent = 0
    try:
        await asyncio.sleep(bypass_jitter(3.0, 0.5))
        while not stop_event.is_set():
            try:
                ps, x, y, z, ms, tick, cnt, sm, st = tracker.next()
                pkt = await build_movement_packet_2001(udp_key_bytes, 0x6B, ps, x, y, z, tick, cnt, ms,
                                                       account_id, match_code, phase="arena")
                await loop.sock_sendto(sock, pkt, addr); sent += 1
                if sent % 30 == 0: print_info(f"[MOVE] #{match_index} sent={sent} {st}({ps}) rate={sm}x")
                base = MOVEMENT_TICK_MS / 1000.0
                try: smx = max(0.7, min(float(sm), 1.6))
                except Exception: smx = 1.0
                wait = max(0.10, min(base / smx, 0.40))
                wait = bypass_packet_jitter(wait, 0.20)
                try: await asyncio.wait_for(stop_event.wait(), timeout=wait); break
                except asyncio.TimeoutError: pass
            except asyncio.CancelledError: break
            except Exception: await asyncio.sleep(0.5)
    except asyncio.CancelledError: pass
    finally: print_info(f"[MOVE] #{match_index} stopped sent={sent}")

async def send_anti_afk_fire(sock, addr, udp_key_bytes, match_code, account_id):
    try:
        _, nr = await layouts_from_mask(match_code)
        try: pid = int(account_id)
        except Exception: pid = 0
        ts = int(time.time() * 1000) & 0xFFFFFFFF
        wid = random.choice([101, 102, 103, 201, 202])
        fire = struct.pack("<IIHB", pid & 0xFFFFFFFF, ts, wid, 1)
        fp = await build_packet(0x68, nr, 0, 104, None, 0, fire, udp_key_bytes, encrypted=False)
        loop = asyncio.get_event_loop()
        await loop.sock_sendto(sock, fp, addr)
        await asyncio.sleep(bypass_jitter(random.uniform(0.15, 0.30), 0.05))
        stop = struct.pack("<IIHB", pid & 0xFFFFFFFF, ts + 200, wid, 0)
        sp = await build_packet(0x68, nr, 0, 105, None, 0, stop, udp_key_bytes, encrypted=False)
        await loop.sock_sendto(sock, sp, addr)
        return True
    except Exception: return False

async def anti_afk_worker(sock, ip, port, udp_key_bytes, match_code, account_id, stop_event, match_index):
    addr = (ip, port); fires = 0
    try:
        await asyncio.sleep(bypass_jitter(2.5, 0.5))
        while not stop_event.is_set():
            try:
                if await send_anti_afk_fire(sock, addr, udp_key_bytes, match_code, account_id): fires += 1
                w = random.uniform(ANTI_AFK_MIN_INTERVAL, ANTI_AFK_MAX_INTERVAL)
                w = bypass_packet_jitter(w, 0.25)
                try: await asyncio.wait_for(stop_event.wait(), timeout=w); break
                except asyncio.TimeoutError: pass
            except asyncio.CancelledError: break
            except Exception: await asyncio.sleep(1.0)
    except asyncio.CancelledError: pass
    finally:
        if fires > 0: print_info(f"[AFK] #{match_index} Fires={fires}")

# ═══════════════════════════ PLAY GAME ═══════════════════════════
async def play_game(server_ip_port, thunder, sharma, udp_key, match_code,
                    account_id, player_region, client_version, key, iv,
                    match_index, on_match_complete=None):
    t0 = time.time()
    ping_task = anti_task = move_task = None
    sock = None
    ping_stop = asyncio.Event(); anti_stop = asyncio.Event(); move_stop = asyncio.Event()
    uid_str = str(account_id); completed = False
    try:
        ip, port = server_ip_port.split(":"); port = int(port)
        rip = await resolve_host_cloudflare(ip)
        loop = asyncio.get_event_loop()
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try: sock.bind(('0.0.0.0', 0))
        except Exception: pass
        optimize_udp_socket(sock); sock.setblocking(False)
        udp_key_bytes = bytes.fromhex(udp_key)
        await asyncio.sleep(bypass_hello_delay())
        hello = await build_hello_packet(f"{account_id}_2585", udp_key_bytes, match_code)
        await loop.sock_sendto(sock, bytes.fromhex(hello), (rip, port))
        ack_state = "waiting_for_hello_reply"
        thunder_sent = False; join_match_rcv = False; local_closed = False
        send_lock = asyncio.Lock(); anti_started = False
        ping_task = asyncio.create_task(keepalive_ping(sock, rip, port, udp_key_bytes, match_code, ping_stop))
        last_activity = time.time()
        print_colored(f"[MATCH #{match_index}] UDP -> {server_ip_port} (DNS:{rip})", Colors.MAGENTA)

        async def start_workers():
            nonlocal anti_task, move_task, anti_started
            if anti_started: return
            anti_started = True
            anti_task = asyncio.create_task(anti_afk_worker(sock, rip, port, udp_key_bytes, match_code,
                                                            account_id, anti_stop, match_index))
            print_success(f"[AFK] Worker #{match_index}")
            if ENABLE_SPEED_MOVEMENT:
                move_task = asyncio.create_task(movement_worker(sock, rip, port, udp_key_bytes, match_code,
                                                                account_id, move_stop, match_index))
                print_success(f"[MOVE] Worker #{match_index} | {MOVEMENT_PATTERN}")

        async def send_startup():
            nonlocal ack_state, thunder_sent
            if thunder_sent: return
            async with send_lock:
                if thunder_sent: return
                try:
                    await loop.sock_sendto(sock, bytes.fromhex(thunder), (rip, port))
                    thunder_sent = True
                    await asyncio.sleep(bypass_jitter(0.1, 0.05))
                    _, nr = await layouts_from_mask(match_code)
                    ack = await build_packet(0x68, nr, 0, 2, None, 1, b"\x01\x00", udp_key_bytes)
                    await loop.sock_sendto(sock, ack, (rip, port))
                    await asyncio.sleep(bypass_jitter(0.2, 0.05))
                    await loop.sock_sendto(sock, bytes.fromhex(sharma), (rip, port))
                    ack_state = "thunder_sharma_sent"
                    print_success(f"[MATCH #{match_index}] Startup delivered")
                    await start_workers()
                except Exception as e: print_error(f"[MATCH #{match_index}] startup: {e}")

        while not local_closed:
            if time.time() - t0 > MAX_MATCH_DURATION: break
            try:
                resp, saddr = await asyncio.wait_for(loop.sock_recvfrom(sock, 65535), timeout=1.5)
                if resp:
                    last_activity = time.time()
                    frame = await decode_packet(resp, udp_key_bytes, match_code)
                    if frame:
                        pt = await classify(frame)
                        if frame['cmd'] in [103, 107]:
                            print_success(f"[MATCH #{match_index}] END cmd={frame['cmd']}")
                            completed = True; local_closed = True; continue
                        if frame['cmd'] == 101:
                            try:
                                _, nr = await layouts_from_mask(match_code)
                                a = await build_packet(0x68, nr, 0, 2, None, 1, b"\x01\x00", udp_key_bytes)
                                await loop.sock_sendto(sock, a, saddr)
                            except Exception: pass
                            continue
                        if pt in ["ACK", "PING", "HELLO", "JOIN_MATCH"]:
                            if pt == "HELLO" and ack_state == "waiting_for_hello_reply":
                                _, r = await reply_for(frame, udp_key_bytes, match_code, ack_style="short")
                                if r: await loop.sock_sendto(sock, r, saddr)
                                ack_state = "ack_sent_waiting"
                            elif pt == "ACK":
                                if ack_state == "waiting_for_hello_reply":
                                    _, r = await reply_for(frame, udp_key_bytes, match_code)
                                    if r: await loop.sock_sendto(sock, r, saddr)
                                    ack_state = "ready_to_send_thunder"
                                elif ack_state == "ack_sent_waiting":
                                    ack_state = "ready_to_send_thunder"
                                else:
                                    _, r = await reply_for(frame, udp_key_bytes, match_code)
                                    if r: await loop.sock_sendto(sock, r, saddr)
                            elif pt == "PING":
                                _, r = await reply_for(frame, udp_key_bytes, match_code)
                                if r: await loop.sock_sendto(sock, r, saddr)
                            elif pt == "JOIN_MATCH" and not join_match_rcv:
                                _, r = await reply_for(frame, udp_key_bytes, match_code)
                                if r: await loop.sock_sendto(sock, r, saddr); join_match_rcv = True
            except asyncio.TimeoutError:
                if ack_state == "ready_to_send_thunder" and not thunder_sent:
                    await send_startup()
                elif ack_state == "waiting_for_hello_reply":
                    if (time.time() - last_activity) > 7.0:
                        try:
                            hp = await build_hello_packet(f"{account_id}_2585", udp_key_bytes, match_code)
                            await loop.sock_sendto(sock, bytes.fromhex(hp), (rip, port))
                        except Exception: pass
                        last_activity = time.time()
                    if (time.time() - t0) > 25.0:
                        print_warning(f"[MATCH #{match_index}] Handshake timeout"); break
                elif ack_state == "thunder_sharma_sent":
                    if (time.time() - last_activity) > MATCH_IDLE_TIMEOUT:
                        print_success(f"[MATCH #{match_index}] Finished naturally")
                        completed = True; break
                continue
            except BlockingIOError: await asyncio.sleep(0.05)
            except OSError: await asyncio.sleep(0.5); continue
            except Exception: await asyncio.sleep(0.5); continue
            if ack_state == "ready_to_send_thunder" and not thunder_sent:
                await start_startup_safe(send_startup)
        return f"match #{match_index} finished"
    except Exception as e:
        print_error(f"[MATCH #{match_index}] {e}"); return f"match #{match_index} error"
    finally:
        if completed:
            try: bot_state.increment_match(uid_str)
            except Exception: pass
            if on_match_complete:
                try: asyncio.create_task(on_match_complete())
                except Exception: pass
        anti_stop.set(); move_stop.set()
        for t in (anti_task, move_task):
            if t:
                try: await asyncio.wait_for(t, timeout=2.0)
                except Exception:
                    t.cancel()
                    try: await t
                    except Exception: pass
        ping_stop.set()
        if ping_task:
            ping_task.cancel()
            try: await ping_task
            except asyncio.CancelledError: pass
        if sock:
            try: sock.close()
            except Exception: pass
        rem = await _dec_match(uid_str)
        total = await _get_total_match_count()
        print_info(f"[MATCH #{match_index}] Closed. UID:{rem} Total:{total}")
        try: bot_state.update_status(uid_str, "IN_MATCH" if rem > 0 else "ONLINE", rem)
        except Exception: pass

async def start_startup_safe(fn):
    try: await fn()
    except Exception: pass

# ═══════════════════════════ FRIEND REQUEST ═══════════════════════════
async def _process_social_packet(raw_bytes, account_data, tag="MAIN"):
    try:
        hex_data = raw_bytes.hex()
        candidates = []
        if len(raw_bytes) >= 6:
            plen = raw_bytes[4]
            if 0 < plen <= (len(raw_bytes) - 5):
                try:
                    inner = bytes(raw_bytes[5:5 + plen])
                    d0 = decode_protobuf_dict_safe(inner) or _wrap_manual(inner)
                    if d0: candidates.append((5, d0))
                except Exception: pass
        for off in [5, 6, 10, 8, 12, 4, 0]:
            if off >= len(hex_data): continue
            try: inner = bytes.fromhex(hex_data[off:])
            except Exception: continue
            decoded = decode_protobuf_dict_safe(inner) or _wrap_manual(inner)
            if decoded: candidates.append((off, decoded))
        if not candidates: return
        candidates.sort(key=lambda x: len(x[1]) if isinstance(x[1], dict) else 0, reverse=True)
        best_off, decoded = candidates[0]
        def _v(c, k):
            if not isinstance(c, dict): return None
            v = c.get(k) if k in c else c.get(str(k))
            if isinstance(v, dict) and "data" in v: return v["data"]
            return v
        f5w = decoded.get("5") or decoded.get(5) if isinstance(decoded, dict) else None
        f5 = f5w["data"] if isinstance(f5w, dict) and "data" in f5w else f5w
        own = str(account_data.get('account_id', '')) if account_data else ''
        target = None
        for container in (f5, decoded):
            if target or not isinstance(container, dict):
                continue
            for fk in [1, 2, 3, 4, 6]:
                c = _v(container, fk)
                if c is not None and not isinstance(c, bool):
                    cs = str(c).strip()
                    if cs.isdigit() and 6 <= len(cs) <= 15 and cs != own:
                        nv = int(cs)
                        if not (1580000000 <= nv <= 2150000000):
                            target = cs; break
        if not target: return
        if not _accept_friend_request or not account_data: return
        jwt = account_data.get('token'); srv = account_data.get('server_url')
        rel = account_data.get('release_version'); own_id = account_data.get('account_id')
        proxy_url = account_data.get('proxy_url')
        if not (jwt and srv and rel and own_id): return
        url = f"{srv.rstrip('/')}/ConfirmFriendRequest"
        fields = {"1": int(target), "2": int(own_id)}
        try:
            payload = bytes.fromhex(encrypt_api(create_proto(fields).hex()))
            hdrs = {
                "authorization": f"Bearer {jwt}",
                "host": srv.replace("https://", "").replace("http://", "").split("/")[0],
                "x-ga": "v1 1", "content-type": "application/x-www-form-urlencoded",
                "accept-encoding": "deflate, gzip", "releaseversion": f"{rel}",
                "user-agent": "UnityPlayer/2022.3.47f1", "accept": "*/*",
                "x-unity-version": "2022.3.47f1",
            }
            if proxy_url:
                async with create_httpx_client(proxy_url=proxy_url, timeout=8.0) as s:
                    r = await s.post(url, headers=hdrs, content=payload)
            else:
                async with httpx.AsyncClient(verify=False, timeout=8.0) as s:
                    r = await s.post(url, headers=hdrs, content=payload)
            if r.status_code == 200 and len(r.content) > 0:
                print_success(f"[FRIEND-{tag}] ✅ {target}")
        except Exception: pass
    except Exception: pass

def _wrap_manual(inner):
    try:
        alt = _decode_proto_manual(inner)
        if alt and len(alt) > 0:
            return {str(k): {"data": v} for k, v in alt.items()}
    except Exception: pass
    return None

def _aes_decrypt_cbc_safe(cipher_bytes: bytes, key: Any, iv: Any) -> Optional[bytes]:
    try:
        if not cipher_bytes or len(cipher_bytes) % 16 != 0:
            return None
        k = bytes.fromhex(key) if isinstance(key, str) and len(key) == 32 else (key.encode() if isinstance(key, str) else bytes(key))
        v = bytes.fromhex(iv) if isinstance(iv, str) and len(iv) == 32 else (iv.encode() if isinstance(iv, str) else bytes(iv))
        plain = AES.new(k, AES.MODE_CBC, v).decrypt(cipher_bytes)
        pad_len = plain[-1]
        if 1 <= pad_len <= 16 and plain[-pad_len:] == bytes([pad_len]) * pad_len:
            return plain[:-pad_len]
        return plain
    except Exception:
        return None

# ═══════════════════════════ TEAM INVITE HANDLER ═══════════════════════════
async def _handle_team_invite(hex_data, pl, uid_str, current_account_data,
                              current_key, current_iv, writer,
                              account_region="BD", client_version="1.132.9",
                              guild_id="", external_lobby=None):
    try:
        if DEBUG_TEAM_PACKETS:
            print_info(f"[TEAM-IN {uid_str}] len={pl} hex={hex_data[:96]}")

        own_acc = str(current_account_data.get('account_id')) if current_account_data else ""
        resolved_details = None
        fallback_dec = None
        fallback_meta = None

        # Prefer offset 10 (exact 5-byte [cmd 2B][len 3B] header) first
        for off in [10, 8, 12, 6, 14, 4, 16, 0, 20, 2]:
            if off >= len(hex_data) or len(hex_data) - off < 4:
                continue
            try:
                inner = bytes.fromhex(hex_data[off:])
            except Exception:
                continue

            dec_opts = []
            d_parser = decode_protobuf_dict_safe(inner)
            if d_parser and isinstance(d_parser, dict) and len(d_parser) > 0:
                dec_opts.append(("parser", d_parser))
            d_manual = _wrap_manual(inner)
            if d_manual and isinstance(d_manual, dict) and len(d_manual) > 0:
                dec_opts.append(("manual", d_manual))

            if not dec_opts and off in (10, 12) and len(inner) % 16 == 0:
                dec_bytes = _aes_decrypt_cbc_safe(inner, current_key, current_iv)
                if dec_bytes:
                    dp = decode_protobuf_dict_safe(dec_bytes) or _wrap_manual(dec_bytes)
                    if dp:
                        dec_opts.append(("aes", dp))

            for dec_name, dec in dec_opts:
                details = extract_team_invite_details(
                    dec, own_uid=uid_str, own_acc_id=own_acc, guild_id=guild_id
                )
                if fallback_dec is None:
                    fallback_dec = dec
                    fallback_meta = (off, dec_name, details)
                if details.get("inviter") and details.get("group_id"):
                    resolved_details = (off, dec_name, dec, details)
                    break
            if resolved_details:
                break

        if not resolved_details:
            if fallback_dec is None:
                return False
            best_off, decoder, details = fallback_meta
            dec = fallback_dec
        else:
            best_off, decoder, dec, details = resolved_details

        inviter = details.get("inviter")
        group_id = details.get("group_id")
        tc = details.get("team_code")
        hint_0500 = details.get("hint_0500")
        print_info(
            f"[TEAM-IN {uid_str}] decoded@{best_off}/{decoder} fields={list(dec.keys())[:20]} "
            f"inviter={inviter} group={str(group_id)[:18] if group_id else None} tc={tc}"
        )

        if hint_0500 and hint_0500.get("code") not in (123, 107):
            print_info(f"[CAPTURE-0500] IDC={hint_0500['idc']} lobby_code={hint_0500['code']} reg={hint_0500['region']}")

        if tc:
            async with _team_state["lock"]:
                _team_state["team_code"] = tc
            print_success(f"[TEAM-IN {uid_str}] 📢 Team Code: {tc}")

        if not (inviter and group_id):
            return False

        now_ts = time.time()
        dedup_key = (uid_str, str(inviter), str(group_id))
        last_acc_ts = _recent_invite_accepts.get(dedup_key, 0.0)
        if (now_ts - last_acc_ts) < 2.5:
            return True
        _recent_invite_accepts[dedup_key] = now_ts
        if len(_recent_invite_accepts) > 256:
            cutoff = now_ts - 60.0
            for k_old in [k for k, ts in _recent_invite_accepts.items() if ts < cutoff]:
                _recent_invite_accepts.pop(k_old, None)

        effective_region = str(
            account_region
            or (current_account_data or {}).get("region")
            or (hint_0500 or {}).get("region")
            or "BD"
        ).upper()
        effective_idc = (hint_0500 or {}).get("idc") or "IDC3"
        effective_ver = str(
            client_version
            or (current_account_data or {}).get("client_version")
            or "1.132.9"
        )

        print_success(
            f"[TEAM-IN {uid_str}] 📨 ACCEPT: inviter={inviter} group={group_id[:16]}... "
            f"reg={effective_region} ver={effective_ver}"
        )
        accepted = False
        for attempt in range(3):
            try:
                acc = accept_team_invite(
                    int(inviter),
                    group_id,
                    current_key,
                    current_iv,
                    region=effective_region,
                    game_version=effective_ver,
                    account_data=current_account_data,
                    idc_tag=effective_idc,
                    lobby_code=107,
                )
                if writer and not writer.is_closing():
                    writer.write(acc)
                    await writer.drain()
                    print_success(f"[TEAM-IN {uid_str}] ✅ accept #{attempt+1} ({len(acc)}B)")
                    accepted = True
                    break
            except Exception as e:
                print_warning(f"[TEAM-IN {uid_str}] accept err #{attempt+1}: {e}")
            await asyncio.sleep(0.5)

        if accepted:
            async with _team_state["lock"]:
                my_sq = _team_state["peer_squad"].get(uid_str)
                sq_expected = len(_team_state["squads"].get(my_sq, [])) if my_sq is not None else TEAM_SIZE
                is_internal_peer = str(inviter) in _team_state["peers"]
            await _team_member_join(uid_str, squad_idx=my_sq if my_sq is not None else 0, expected_size=max(1, sq_expected))

            if external_lobby is not None:
                external_lobby["active"] = not is_internal_peer
                external_lobby["inviter"] = str(inviter)
                external_lobby["group_id"] = str(group_id)
                external_lobby["joined_at"] = time.time()
                external_lobby["last_ready_at"] = 0.0

            # Send Ready (0519) immediately + follow-up so the bot appears Ready in the player's squad
            try:
                own_id_num = int(own_acc) if own_acc.isdigit() else int(uid_str)
                await asyncio.sleep(0.45)
                if writer and not writer.is_closing():
                    rdy = ready_for_game(own_id_num, current_key, current_iv)
                    writer.write(rdy)
                    await writer.drain()
                    if external_lobby is not None:
                        external_lobby["last_ready_at"] = time.time()
                    print_success(f"[TEAM-IN {uid_str}] 🎮 Ready (0519) sent — waiting in lobby for match start!")
            except Exception as re_err:
                print_warning(f"[TEAM-IN {uid_str}] ready err: {re_err}")
        return True
    except Exception as e:
        print_warning(f"[TEAM-IN {uid_str}] error: {e}")
        return False

# ═══════════════════════════ FUNCTIONAL (MAIN) — BATTLE ROYALE ONLY ═══════════════════════════
async def functional_battle_royale(addrs, starter_packet, account_region, client_version,
                                    key, iv, account_id="", account_data=None,
                                    account_level=2, max_reconnects=10):
    reconnects = 0
    ip, port = addrs.split(":")
    play_matches: List[asyncio.Task] = []
    no_response_count = 0
    search_attempts = 0
    last_start_time = 0.0
    uid_str = str(account_id)
    current_level = int(account_level or 2)
    consecutive_parse_failures = 0
    current_token = starter_packet
    current_key = key; current_iv = iv
    current_account_data = account_data
    reconnect_count_total = 0
    region_index = 0
    current_search_region = REGION_ROTATION_LIST[0]
    _writer_ref = {"w": None}
    _team_active = {"flag": True}

    async def trigger_post_match_refresh():
        await asyncio.sleep(EXP_REFRESH_AFTER_MATCH_DELAY)
        try:
            cd = bot_state.account_credentials.get(uid_str)
            if cd: await refresh_account_profile(cd)
        except Exception: pass

    async def _assign_my_squad():
        """Deterministically partition online peers into open squads of TEAM_SIZE."""
        async with _team_state["lock"]:
            return assign_peer_to_squad_unlocked(_team_state, uid_str, TEAM_SIZE)

    # ═══════════ MULTI-SQUAD LEADER: create → invite-loop → ready → start ═══════════
    async def _team_coordinator():
        try:
            while _team_active["flag"]:
                if bot_state.is_paused(uid_str): return

                settle_start = time.time()
                deadline = settle_start + min(TEAM_PEER_WAIT_TIMEOUT, 28.0)
                last_n = 0
                stable_since = settle_start
                while time.time() < deadline:
                    if bot_state.is_paused(uid_str) or not _team_active["flag"]: return
                    async with _team_state["lock"]:
                        n = len(_team_state["peers"])
                    if n > last_n:
                        last_n = n
                        stable_since = time.time()
                    expected_workers = _expected_active_bot_count()
                    if n >= expected_workers and n >= 1:
                        break
                    elapsed = time.time() - settle_start
                    if n >= 1 and elapsed >= 16.0 and (time.time() - stable_since) >= 5.0:
                        break
                    await asyncio.sleep(0.5)

                squad_idx, squad_peers, is_leader = await _assign_my_squad()
                if squad_idx is None or not squad_peers:
                    return
                proxy_pool.register_squad(uid_str, squad_idx)

                # Stagger later squads using dynamic cluster stagger interval
                rt_cluster = load_runtime_cluster_config()
                stagger_step = max(0.5, float(rt_cluster.get("squadStaggerSec", 3.5)))
                stagger_delay = TEAM_READY_DELAY + (squad_idx * random.uniform(stagger_step * 0.75, stagger_step * 1.25))
                await asyncio.sleep(stagger_delay)
                if not _team_active["flag"] or bot_state.is_paused(uid_str):
                    return

                # Re-read live squad assignment after stagger delay
                squad_idx, squad_peers, is_leader = await _assign_my_squad()
                if squad_idx is None or not squad_peers:
                    return
                proxy_pool.register_squad(uid_str, squad_idx)

                if not is_leader:
                    print_info(f"[TEAM] {uid_str} in squad #{squad_idx+1} waiting as member (Leader: {squad_peers[0]})...")
                    abandoned_since = None
                    while _team_active["flag"]:
                        if bot_state.is_paused(uid_str): return
                        await asyncio.sleep(2.0)
                        requeue_needed = False
                        async with _team_state["lock"]:
                            cur_peers = list(_team_state["squads"].get(squad_idx, []))
                            cur_leader = cur_peers[0] if cur_peers else None
                            cur_status = _team_state["squad_status"].get(squad_idx, "forming")
                            leader_alive = cur_leader is not None and cur_leader in _team_state["peers"]
                        async with _team_state["members_lock"]:
                            already_in_team = uid_str in _team_state["squad_members"].get(squad_idx, set())
                        if cur_leader == uid_str and cur_status not in ("in_match", "closed"):
                            requeue_needed = True
                        elif cur_status in ("in_match", "closed") and already_in_team:
                            if abandoned_since is None:
                                abandoned_since = time.time()
                            elif (time.time() - abandoned_since) >= 15.0:
                                async with _team_state["lock"]:
                                    _team_state["peer_squad"].pop(uid_str, None)
                                    if squad_idx in _team_state["squads"]:
                                        _team_state["squads"][squad_idx] = [
                                            p for p in _team_state["squads"][squad_idx] if p != uid_str
                                        ]
                                        if not _team_state["squads"][squad_idx]:
                                            _team_state["squads"].pop(squad_idx, None)
                                            _team_state["squad_status"].pop(squad_idx, None)
                                requeue_needed = True
                        elif not already_in_team and (not leader_alive or cur_status in ("in_match", "closed")):
                            if abandoned_since is None:
                                abandoned_since = time.time()
                            elif (time.time() - abandoned_since) >= 4.0:
                                async with _team_state["lock"]:
                                    _team_state["peer_squad"].pop(uid_str, None)
                                    if squad_idx in _team_state["squads"]:
                                        _team_state["squads"][squad_idx] = [
                                            p for p in _team_state["squads"][squad_idx] if p != uid_str
                                        ]
                                        if not _team_state["squads"][squad_idx]:
                                            _team_state["squads"].pop(squad_idx, None)
                                            _team_state["squad_status"].pop(squad_idx, None)
                                requeue_needed = True
                        else:
                            abandoned_since = None
                        if requeue_needed:
                            print_warning(f"[TEAM] 🔄 {uid_str} re-forming squad after leader left...")
                            break
                    if not _team_active["flag"] or bot_state.is_paused(uid_str):
                        return
                    continue

                async with _team_state["lock"]:
                    _team_state["squad_status"][squad_idx] = "inviting"
                    _team_state["team_code"] = None
                    _team_state["pk_code"] = None
                    squad_peers = list(_team_state["squads"].get(squad_idx, [uid_str]))
                expected_size = max(1, len(squad_peers))

                rt_mode = load_runtime_match_mode()
                mode_banner = "[GUILD-WARS]" if rt_mode["is_guild_wars"] else "[NORMAL-BR]"
                print_success(f"[TEAM] 👑 {uid_str} {mode_banner} creating squad #{squad_idx+1} ({expected_size} bots, lobby={rt_mode['lobby_code']})...")

                own_id_num = None
                if current_account_data: own_id_num = current_account_data.get('account_id')
                if not own_id_num:
                    try: own_id_num = int(uid_str)
                    except Exception: own_id_num = 0

                try:
                    pkt = create_team(current_key, current_iv, client_version, account_data=current_account_data, team_mode_code=rt_mode["lobby_code"])
                    if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                        _writer_ref["w"].write(pkt); await _writer_ref["w"].drain()
                        print_info(f"[TEAM] [Squad #{squad_idx+1}] create_team sent ({len(pkt)}B)")
                        await _team_member_reset(keep_leader=True, squad_idx=squad_idx, leader_uid=uid_str)
                        await _team_member_join(uid_str, squad_idx=squad_idx, expected_size=expected_size)
                except Exception as e:
                    print_error(f"[TEAM] create_team: {e}")

                await asyncio.sleep(bypass_jitter(TEAM_CREATE_WAIT, 0.5))

                def _resolve_peer_uids(sq_list, peers_map):
                    out = []
                    for peer_uid in sq_list:
                        if peer_uid == uid_str: continue
                        info = peers_map.get(peer_uid, {})
                        pa = None
                        try: pa = info["data"].get("account_id")
                        except Exception: pass
                        if not pa: pa = peer_uid
                        out.append((peer_uid, int(pa)))
                    return out

                heartbeat_stop = asyncio.Event()
                async def heartbeat_loop():
                    while not heartbeat_stop.is_set():
                        try:
                            if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                                pkt = team_fresh(int(own_id_num), current_key, current_iv)
                                _writer_ref["w"].write(pkt); await _writer_ref["w"].drain()
                        except Exception: pass
                        try: await asyncio.wait_for(heartbeat_stop.wait(), timeout=TEAM_HEARTBEAT_INTERVAL)
                        except asyncio.TimeoutError: pass
                hb_task = asyncio.create_task(heartbeat_loop())

                print_success(f"[TEAM] 🎯 [Squad #{squad_idx+1}] Invite-loop start (target={expected_size})")
                invite_start = time.time()
                cycle = 0
                while time.time() - invite_start < TEAM_INVITE_MAX_TIME:
                    if not _team_active["flag"]: break
                    if bot_state.is_paused(uid_str): break
                    async with _team_state["lock"]:
                        live_sq = list(_team_state["squads"].get(squad_idx, [uid_str]))
                        peers_map = dict(_team_state["peers"])
                    live_targets = _resolve_peer_uids(live_sq, peers_map)
                    cur_expected = max(1, len(live_sq))
                    cnt = await _team_member_count(squad_idx)
                    if cnt >= cur_expected and (len(live_sq) >= min(TEAM_SIZE, _expected_active_bot_count()) or (time.time() - invite_start) >= 6.0):
                        print_success(f"[TEAM] 🎉 [Squad #{squad_idx+1}] Full squad ({cnt}/{cur_expected})!")
                        break
                    cycle += 1
                    for p_uid, tuid in live_targets:
                        async with _team_state["members_lock"]:
                            joined = str(tuid) in _team_state["members"] or p_uid in _team_state["members"]
                        if joined: continue
                        try:
                            inv = invite_player_in_team(tuid, current_key, current_iv, region=account_region)
                            if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                                _writer_ref["w"].write(inv); await _writer_ref["w"].drain()
                                print_success(f"[TEAM] 📨 [Squad #{squad_idx+1}] invite {tuid} cycle#{cycle}")
                        except Exception as e:
                            print_warning(f"[TEAM] invite err: {e}")
                        await asyncio.sleep(bypass_jitter(0.5, 0.15))
                    try: await asyncio.wait_for(heartbeat_stop.wait(), timeout=TEAM_INVITE_CYCLE_WAIT)
                    except asyncio.TimeoutError: pass

                final_cnt = await _team_member_count(squad_idx)
                async with _team_state["lock"]:
                    cur_expected = max(1, len(_team_state["squads"].get(squad_idx, [uid_str])))
                print_colored(f"[TEAM] ══ [Squad #{squad_idx+1}] FINAL: In team ({final_cnt}/{cur_expected}) ══", Colors.MAGENTA)

                if cur_expected > 1:
                    await asyncio.sleep(bypass_jitter(TEAM_FINAL_WAIT, 0.8))
                heartbeat_stop.set()
                try: hb_task.cancel(); await hb_task
                except Exception: pass

                async with _team_state["lock"]:
                    _team_state["squad_status"][squad_idx] = "searching"

                print_success(f"[TEAM] 🚀 [Squad #{squad_idx+1}] Leader {uid_str} loop: ready → 1s → start")
                while _team_active["flag"]:
                    try:
                        if bot_state.is_paused(uid_str): break
                        cur_mode = load_runtime_match_mode(account_level=current_level)
                        if cur_mode.get("is_solo_fast_mode"):
                            print_warning(f"[SCHEDULE] Switched to {cur_mode['mode_banner']}! Exiting squad coordinator...")
                            return
                        if (
                            cur_mode["active_mode"] != rt_mode["active_mode"]
                            or cur_mode.get("game_playlist") != rt_mode.get("game_playlist")
                            or cur_mode.get("lobby_code") != rt_mode.get("lobby_code")
                            or cur_mode.get("start_code") != rt_mode.get("start_code")
                        ):
                            print_warning(f"[SCHEDULE] Mode switched {rt_mode.get('game_playlist')} -> {cur_mode['mode_banner']}! Recreating loop...")
                            break
                        async with _team_state["lock"]:
                            still_leader = (uid_str in _team_state["squad_leaders"] or _team_state["leader_uid"] == uid_str)
                            live_sq = list(_team_state["squads"].get(squad_idx, []))
                            peers_map = dict(_team_state["peers"])
                        if not still_leader: break

                        # Invite any late-arriving peer in our squad before match starts
                        late_invited = False
                        for p_uid, tuid in _resolve_peer_uids(live_sq, peers_map):
                            async with _team_state["members_lock"]:
                                sq_set = _team_state["squad_members"].get(squad_idx, set())
                                joined = (str(tuid) in sq_set or p_uid in sq_set)
                            if not joined:
                                try:
                                    inv = invite_player_in_team(tuid, current_key, current_iv, region=account_region)
                                    if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                                        _writer_ref["w"].write(inv); await _writer_ref["w"].drain()
                                        late_invited = True
                                except Exception: pass
                        if late_invited:
                            try:
                                pkt = team_fresh(int(own_id_num), current_key, current_iv)
                                if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                                    _writer_ref["w"].write(pkt); await _writer_ref["w"].drain()
                            except Exception: pass
                            await asyncio.sleep(1.8)

                        oid = current_account_data.get('account_id', own_id_num) if current_account_data else own_id_num
                        try:
                            rdy = ready_for_game(int(oid), current_key, current_iv)
                            if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                                _writer_ref["w"].write(rdy); await _writer_ref["w"].drain()
                        except Exception as e: print_warning(f"[TEAM] ready err: {e}")
                        await asyncio.sleep(bypass_jitter(1.0, 0.25))
                        sm = start_match_team(
                            int(oid), current_key, current_iv, region=account_region,
                            match_mode_code=cur_mode["start_code"],
                            custom_hex=cur_mode["custom_start_hex"],
                        )
                        if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                            _writer_ref["w"].write(sm); await _writer_ref["w"].drain()
                    except Exception as e: print_warning(f"[TEAM] start err: {e}")
                    try: await asyncio.wait_for(asyncio.sleep(bypass_jitter(5.0, 1.0)), timeout=6.5)
                    except asyncio.TimeoutError: pass
                else:
                    return
                continue
        except asyncio.CancelledError: raise
        except Exception as e:
            print_error(f"[TEAM] coordinator: {e}")
            traceback.print_exc()

    async def _member_match_trigger():
        try:
            wait_deadline = time.time() + 90.0
            my_sq = 0
            while _team_active["flag"] and time.time() < wait_deadline:
                if bot_state.is_paused(uid_str): return
                async with _team_state["lock"]:
                    my_sq = _team_state["peer_squad"].get(uid_str)
                    sq_peers = _team_state["squads"].get(my_sq, []) if my_sq is not None else []
                    is_ldr = (uid_str in _team_state["squad_leaders"]) or bool(sq_peers and sq_peers[0] == uid_str)
                    sq_st = _team_state["squad_status"].get(my_sq, "forming") if my_sq is not None else "forming"
                async with _team_state["members_lock"]:
                    joined = (
                        uid_str in _team_state["squad_members"].get(my_sq, set())
                        if my_sq is not None else (uid_str in _team_state["members"])
                    )
                if is_ldr:
                    await asyncio.sleep(2.0)
                    continue
                if joined and sq_st == "searching":
                    break
                await asyncio.sleep(1.0)
            async with _team_state["lock"]:
                my_sq = _team_state["peer_squad"].get(uid_str)
                sq_peers = _team_state["squads"].get(my_sq, []) if my_sq is not None else []
                is_ldr = (uid_str in _team_state["squad_leaders"]) or bool(sq_peers and sq_peers[0] == uid_str)
                if is_ldr:
                    return
            async with _team_state["members_lock"]:
                joined = (
                    uid_str in _team_state["squad_members"].get(my_sq, set())
                    if my_sq is not None else (uid_str in _team_state["members"])
                )
            if not joined:
                return
            print_success(f"[TEAM] 🚀 [Squad #{my_sq+1}] Member {uid_str}: ready → 1s → start")
            my_id = current_account_data.get('account_id', uid_str) if current_account_data else uid_str
            while _team_active["flag"]:
                try:
                    if bot_state.is_paused(uid_str): break
                    if _writer_ref["w"] and not _writer_ref["w"].is_closing():
                        try:
                            rdy = ready_for_game(int(my_id), current_key, current_iv)
                            _writer_ref["w"].write(rdy); await _writer_ref["w"].drain()
                        except Exception as e: print_warning(f"[TEAM] member ready err: {e}")
                        await asyncio.sleep(bypass_jitter(1.0, 0.25))
                        cur_mode = load_runtime_match_mode()
                        sm = start_match_team(
                            int(my_id), current_key, current_iv, region=account_region,
                            match_mode_code=cur_mode["start_code"],
                            custom_hex=cur_mode["custom_start_hex"],
                        )
                        _writer_ref["w"].write(sm); await _writer_ref["w"].drain()
                except Exception as e: print_warning(f"[TEAM] member trigger: {e}")
                try: await asyncio.wait_for(asyncio.sleep(bypass_jitter(5.0, 1.0)), timeout=6.5)
                except asyncio.TimeoutError: pass
        except asyncio.CancelledError: raise
        except Exception as e: print_warning(f"[TEAM] member outer: {e}")

    try:
        while True:
            writer = None; gateway_ping_task = None
            team_coord_task = None; member_trigger_task = None
            try:
                if current_account_data:
                    fresh = None
                    if current_account_data.get('auth_type') == 'guest' and current_account_data.get('auth_uid'):
                        fresh = cache_get(str(current_account_data['auth_uid']))
                    elif current_account_data.get('auth_type') == 'token' and current_account_data.get('auth_token'):
                        fresh = cache_get(f"tok_{current_account_data['auth_token'][:20]}")
                    if fresh:
                        current_account_data = fresh
                        current_key = fresh['aes_ak']; current_iv = fresh['iv_i']
                        current_token = await build_tcp_startup_packet(
                            fresh['account_id'], fresh['token'], fresh['server_time'],
                            current_key, current_iv,
                            region=fresh.get('region', account_region), typ='OnLine')
                        try:
                            lv = int(fresh.get('level', current_level) or current_level)
                            if lv != current_level: current_level = lv
                        except Exception: pass
                    else:
                        print_warning(f"[FUNC] Cache miss {uid_str} -> re-login")
                        try:
                            if current_account_data.get('auth_uid'):
                                cache_invalidate(str(current_account_data['auth_uid']))
                            if current_account_data.get('auth_token'):
                                cache_invalidate(f"tok_{current_account_data['auth_token'][:20]}")
                        except Exception: pass
                        raise ConnectionError("Cache expired")

                try:
                    if uid_str in bot_state.accounts:
                        ll = int(bot_state.accounts[uid_str].get('level', current_level) or current_level)
                        if ll != current_level:
                            print_info(f"[LEVEL] {uid_str}: {current_level} -> {ll}")
                            current_level = ll
                except Exception: pass

                rip = await resolve_host_cloudflare(ip)
                reader, writer = await asyncio.open_connection(rip, int(port))
                _writer_ref["w"] = writer
                raw_sock = writer.get_extra_info('socket')
                if raw_sock: optimize_tcp_socket(raw_sock)
                await asyncio.sleep(bypass_hello_delay())
                writer.write(bytes.fromhex(current_token)); await writer.drain()
                try:
                    ka = await send_keep_alive(account_region)
                    if ka and not writer.is_closing():
                        writer.write(ka); await asyncio.wait_for(writer.drain(), timeout=3)
                except Exception: pass

                async def func_gateway_keepalive():
                    ka_bytes = await send_keep_alive(account_region)
                    while True:
                        await asyncio.sleep(bypass_ka_jitter(5.0))
                        try:
                            if writer and not writer.is_closing():
                                writer.write(ka_bytes); await writer.drain()
                        except Exception: break
                gateway_ping_task = asyncio.create_task(func_gateway_keepalive())

                connection_start_time = asyncio.get_running_loop().time()
                last_watchdog_check = connection_start_time
                search_attempts = 0
                if reconnect_count_total > 0 and (reconnect_count_total % REGION_ROTATE_EVERY_N == 0):
                    region_index = (region_index + 1) % len(REGION_ROTATION_LIST)
                    current_search_region = REGION_ROTATION_LIST[region_index]
                    print_warning(f"[REGION ROTATE] {uid_str} -> {current_search_region}")
                else:
                    current_search_region = REGION_ROTATION_LIST[region_index]

                print_success(f"[FUNC] TCP connected {uid_str} (DNS:{rip} Lvl:{current_level} R:{current_search_region})")
                reconnects = 0; no_response_count = 0; last_start_time = 0.0

                async with _team_state["lock"]:
                    _team_state["peers"][uid_str] = {
                        "writer": writer, "data": current_account_data,
                        "key": current_key, "iv": current_iv}

                async def send_solo_start_match():
                    nonlocal search_attempts, current_level
                    search_attempts += 1
                    try:
                        await asyncio.sleep(random.uniform(0.15, 0.35))
                        try:
                            own_id = current_account_data.get('account_id') if current_account_data else uid_str
                            rdy = ready_for_game(int(own_id), current_key, current_iv)
                            if writer and not writer.is_closing():
                                writer.write(rdy); await writer.drain()
                        except Exception: pass
                        await asyncio.sleep(0.85)
                        try:
                            cur_lvl = int((bot_state.accounts.get(uid_str) or {}).get('level') or current_level or 1)
                        except Exception:
                            cur_lvl = int(current_level or 1)
                        current_level = cur_lvl
                        cur_mode = load_runtime_match_mode(account_level=cur_lvl)
                        if cur_mode.get("is_solo_fast_mode"):
                            pkt = build_fast_mode_start_packet(
                                cur_mode["mode_id"],
                                current_search_region,
                                client_version,
                                current_key,
                                current_iv,
                                pkt_region=account_region,
                            )
                            if writer and not writer.is_closing():
                                writer.write(pkt); await writer.drain()
                            print_info(f"[{cur_mode['mode_banner']}] Lv.{cur_lvl} search sent ({len(pkt)}B) R={current_search_region}")
                        else:
                            mode_tag = "BR-RANKED" if cur_mode.get("resolved_playlist") == "br_ranked" else ("GUILD-WARS" if cur_mode["is_guild_wars"] else "BR")
                            c_hex = cur_mode.get("custom_start_hex") or ""
                            if cur_mode["is_guild_wars"] and (c_hex.startswith("0809") or int(cur_mode.get("start_code", 410)) != 410):
                                own_id = current_account_data.get('account_id') if current_account_data else uid_str
                                ct = create_team(current_key, current_iv, client_version, region=account_region, account_data=current_account_data, team_mode_code=cur_mode["lobby_code"])
                                if writer and not writer.is_closing():
                                    writer.write(ct); await writer.drain()
                                await asyncio.sleep(0.45)
                                sm = start_match_team(int(own_id), current_key, current_iv, region=account_region, match_mode_code=cur_mode["start_code"], custom_hex=c_hex)
                                if writer and not writer.is_closing():
                                    writer.write(sm); await writer.drain()
                                print_info(f"[{mode_tag}] Solo squad-start sent (lobby={cur_mode['lobby_code']}, start={cur_mode['start_code']})")
                            else:
                                await start_game_battle_royale(
                                    current_search_region, client_version, writer, current_key, current_iv,
                                    custom_hex=c_hex, mode_label=mode_tag,
                                )
                    except Exception as e:
                        print_warning(f"[SOLO] start err: {e}")

                boot_rt = load_runtime_match_mode(account_level=current_level)
                use_team_mode = TEAM_MODE and not boot_rt.get("is_solo_fast_mode", False)
                last_mode_check = 0.0
                tcp_buf = bytearray()
                tcp_buf_ts = 0.0
                external_lobby = {
                    "active": False,
                    "inviter": None,
                    "group_id": None,
                    "joined_at": 0.0,
                    "last_ready_at": 0.0,
                }

                if AUTO_MATCH_ENABLED:
                    if use_team_mode:
                        team_coord_task = asyncio.create_task(_team_coordinator())
                        member_trigger_task = asyncio.create_task(_member_match_trigger())
                    else:
                        await send_solo_start_match()
                        last_start_time = asyncio.get_running_loop().time()
                else:
                    print_info(f"[LOBBY] {uid_str} online & ready for invites (reg={account_region}, ver={client_version})")

                while True:
                    if bot_state.is_paused(uid_str):
                        break
                    play_matches[:] = [m for m in play_matches if not m.done()]
                    active = await _get_match_count(uid_str)
                    try: bot_state.update_status(uid_str, "ONLINE" if active == 0 else "IN_MATCH", active)
                    except Exception: pass

                    now = asyncio.get_running_loop().time()
                    wall_now = time.time()
                    if (now - last_mode_check) >= 2.0:
                        last_mode_check = now
                        chk_rt = load_runtime_match_mode(account_level=current_level)
                        chk_use_team = TEAM_MODE and not chk_rt.get("is_solo_fast_mode", False)
                        if AUTO_MATCH_ENABLED and (
                            chk_use_team != use_team_mode
                            or chk_rt.get("game_playlist") != boot_rt.get("game_playlist")
                            or chk_rt.get("active_mode") != boot_rt.get("active_mode")
                        ):
                            print_warning(f"[SCHEDULE] Playlist toggled ({boot_rt.get('game_playlist')} -> {chk_rt.get('game_playlist')}), reconnecting {uid_str}...")
                            break
                        boot_rt = chk_rt

                    if AUTO_MATCH_ENABLED:
                        if not use_team_mode and active == 0 and len(play_matches) == 0 and (now - last_start_time >= START_MATCH_INTERVAL):
                            await send_solo_start_match()
                            last_start_time = now
                        if now - last_watchdog_check >= MATCH_WATCHDOG_CHECK:
                            last_watchdog_check = now
                            sd = now - connection_start_time
                            if sd > 30: print_warning(f"[WATCHDOG] {uid_str} searching {int(sd)}s att={search_attempts}")
                            if sd > MATCH_SEARCH_TIMEOUT:
                                raise ConnectionError("Search watchdog")
                        if search_attempts >= MAX_SEARCH_ATTEMPTS:
                            raise ConnectionError("Max attempts")
                    elif external_lobby["active"] and active == 0 and (wall_now - external_lobby["last_ready_at"]) >= 12.0:
                        try:
                            own_id = current_account_data.get('account_id') if current_account_data else uid_str
                            if writer and not writer.is_closing():
                                rdy_hb = ready_for_game(int(own_id), current_key, current_iv)
                                writer.write(rdy_hb)
                                await writer.drain()
                                external_lobby["last_ready_at"] = wall_now
                        except Exception:
                            pass

                    try:
                        chunk = await asyncio.wait_for(reader.read(8192), timeout=0.5)
                    except asyncio.TimeoutError:
                        if tcp_buf and tcp_buf_ts and (wall_now - tcp_buf_ts) >= 2.0:
                            frames = [bytes(tcp_buf)]
                            tcp_buf.clear()
                            tcp_buf_ts = 0.0
                        else:
                            if AUTO_MATCH_ENABLED:
                                no_response_count += 1
                                if use_team_mode:
                                    if no_response_count > TEAM_IDLE_ITERS_TEAM:
                                        raise ConnectionError("Team idle timeout")
                                else:
                                    if no_response_count > 80: raise ConnectionError("idle")
                            continue
                    else:
                        if not chunk:
                            raise ConnectionError("closed")
                        no_response_count = 0
                        tcp_buf.extend(chunk)
                        frames = pop_tcp_frames(tcp_buf)
                        tcp_buf_ts = wall_now if tcp_buf else 0.0

                    match_reconnect_needed = False
                    for data in frames:
                        hex_data = data.hex()
                        pl = len(data)

                        if DEBUG_TEAM_PACKETS and not hex_data.startswith(("0300", "0600", "0200")):
                            print_info(f"[RAW-IN {uid_str}] len={pl} prefix={hex_data[:24]}")

                        if hex_data.startswith("06") and pl > 20:
                            await _process_social_packet(data, current_account_data, tag="MAIN")
                            continue

                        if hex_data.startswith("05") and pl > 10:
                            cur_guild = str(boot_rt.get("guild_id") or "")
                            handled = await _handle_team_invite(
                                hex_data,
                                pl,
                                uid_str,
                                current_account_data,
                                current_key,
                                current_iv,
                                writer,
                                account_region=account_region,
                                client_version=client_version,
                                guild_id=cur_guild,
                                external_lobby=external_lobby,
                            )
                            if not handled and DEBUG_TEAM_PACKETS:
                                print_info(f"[TEAM-RAW {uid_str}] unhandled 05xx len={pl} hex={hex_data[:120]}")
                            continue

                        if hex_data.startswith("0300") and 10 < pl < 30:
                            continue

                        if hex_data.startswith("0300") and pl >= 300:
                            print_colored("=" * 60, Colors.GREEN)
                            print_colored("MATCH FOUND! Loading...", Colors.GREEN)
                            print_colored("=" * 60, Colors.GREEN)

                            external_lobby["active"] = False
                            for tk in (team_coord_task, member_trigger_task):
                                if tk and not tk.done():
                                    tk.cancel()
                                    try: await tk
                                    except asyncio.CancelledError: pass
                            team_coord_task = None; member_trigger_task = None
                            _team_active["flag"] = False
                            async with _team_state["lock"]:
                                _remove_peer_from_team_unlocked(_team_state, uid_str, mark_squad_status="in_match")
                            await _team_member_leave(uid_str)

                            try:
                                try:
                                    res = json.loads(await decode_protobuf(hex_data[10:]))
                                except Exception:
                                    alt_0300 = _decode_proto_manual(bytes.fromhex(hex_data[10:]))
                                    res = {str(k): {"data": v} for k, v in alt_0300.items()} if alt_0300 else {}
                                token = udp_key = match_code = server_ip_port = None
                                match_account_id = block_val = None
                                if '42' in res and 'data' in res['42']:
                                    match_code = res['42']['data']
                                if '5' in res and 'data' in res['5']:
                                    r5 = res['5']['data']
                                    if isinstance(r5, dict):
                                        server_ip_port = r5.get('2', {}).get('data') if isinstance(r5.get('2'), dict) else r5.get('2')
                                        udp_key = r5.get('3', {}).get('data') if isinstance(r5.get('3'), dict) else r5.get('3')
                                        token = r5.get('4', {}).get('data') if isinstance(r5.get('4'), dict) else r5.get('4')
                                        if '42' in r5:
                                            match_code = r5['42']['data'] if isinstance(r5['42'], dict) else r5['42']
                                        block_val = r5.get('1', {}).get('data') if isinstance(r5.get('1'), dict) else r5.get('1')
                                if '1' in res and 'data' in res['1']:
                                    match_account_id = res['1']['data']

                                effective = match_account_id or account_id or "BD_BOT"
                                if token and udp_key and match_code and server_ip_port:
                                    try:
                                        async with _team_state["lock"]:
                                            _team_state["pk_code"] = str(match_code)
                                            _team_state["team_code"] = str(match_code)
                                        print_colored(f"[PK] 🎯 Room Code: {match_code}", Colors.MAGENTA)
                                        print_colored(f"[PK] 🌐 Server: {server_ip_port}", Colors.MAGENTA)
                                        print_colored(f"[PK] 🔑 UDP Key: {udp_key}", Colors.MAGENTA)
                                    except Exception: pass

                                    acc_tok = current_account_data.get('access_token', '') if current_account_data else ""
                                    cur_mode = load_runtime_match_mode(account_level=current_level)
                                    mid, mp = extract_match_found_mode_map(
                                        res,
                                        fallback_mode=cur_mode.get("mode_id") or 1,
                                        fallback_map=cur_mode.get("map_id") or 1,
                                    )
                                    print_info(f"[CAPTURE-0300] mode_id={mid} map_id={mp} match={match_code} srv={server_ip_port}")
                                    tag = cur_mode.get("mode_banner") or ("GUILD_WARS" if cur_mode["is_guild_wars"] else "BATTLE_ROYALE")
                                    print_info(f"[TARGET] {tag} mid={mid} mp={mp}")
                                    thunder, sharma = await build_match_startup_packets(
                                        token, udp_key, match_code, effective, block_val or 0,
                                        server_ip=server_ip_port, region=account_region,
                                        client_version=client_version, access_token=acc_tok,
                                        mode_id=mid, map_id=mp)
                                    match_index = await _inc_match(uid_str)
                                    total = await _get_total_match_count()
                                    print_colored(f"[MATCH #{match_index}] UDP -> {server_ip_port} ({tag})", Colors.CYAN)

                                    new_match = asyncio.create_task(play_game(
                                        server_ip_port, thunder, sharma, udp_key, match_code,
                                        effective, current_search_region, client_version,
                                        current_key, current_iv,
                                        match_index=match_index, on_match_complete=trigger_post_match_refresh))
                                    play_matches.append(new_match)
                                    consecutive_parse_failures = 0

                                    async def drain_gw():
                                        drain_buf = bytearray()
                                        while not new_match.done():
                                            try:
                                                dg = await asyncio.wait_for(reader.read(4096), timeout=1.0)
                                                if not dg: break
                                                drain_buf.extend(dg)
                                                for df in pop_tcp_frames(drain_buf):
                                                    gh = df.hex()
                                                    if gh.startswith("06") and len(df) > 20:
                                                        await _process_social_packet(df, current_account_data, tag="DRAIN")
                                            except asyncio.TimeoutError: continue
                                            except Exception: break
                                    drain_task = asyncio.create_task(drain_gw())
                                    try: await new_match
                                    except Exception as e: print_error(f"[MATCH #{match_index}] {e}")
                                    finally:
                                        drain_task.cancel()
                                        try: await drain_task
                                        except asyncio.CancelledError: pass
                                    play_matches[:] = [m for m in play_matches if not m.done()]

                                    async with _team_state["lock"]:
                                        _remove_peer_from_team_unlocked(_team_state, uid_str, mark_squad_status="closed")
                                        _team_state["pk_code"] = None
                                    await _team_member_leave(uid_str)
                                    _team_active["flag"] = True
                                    try: writer.close(); await writer.wait_closed()
                                    except Exception: pass
                                    print_info(f"[FUNC] {uid_str} reconnect in {NEW_MATCH_DELAY}s...")
                                    await asyncio.sleep(NEW_MATCH_DELAY)
                                    reconnect_count_total += 1
                                    match_reconnect_needed = True
                                    break
                                else:
                                    consecutive_parse_failures += 1
                                    print_warning(f"[FUNC] Non-match big pkt #{consecutive_parse_failures}")
                                    if consecutive_parse_failures >= MAX_CONSECUTIVE_PARSE_FAILURES:
                                        consecutive_parse_failures = 0
                                    try: writer.close(); await writer.wait_closed()
                                    except Exception: pass
                                    await asyncio.sleep(NON_MATCH_RECONNECT_DELAY)
                                    match_reconnect_needed = True
                                    break
                            except Exception as e:
                                print_error(f"[FUNC] Match parse: {e}")
                                consecutive_parse_failures += 1
                                try: writer.close(); await writer.wait_closed()
                                except Exception: pass
                                await asyncio.sleep(NON_MATCH_RECONNECT_DELAY)
                                match_reconnect_needed = True
                                break

                        if 30 <= pl <= 40: continue

                    if match_reconnect_needed:
                        break

            except asyncio.CancelledError:
                print_warning(f"[FUNC] Cancelled — cancel {len(play_matches)} UDP")
                for m in play_matches:
                    if not m.done(): m.cancel()
                if play_matches:
                    await asyncio.gather(*play_matches, return_exceptions=True)
                play_matches.clear()
                if gateway_ping_task: gateway_ping_task.cancel()
                async with _team_state["lock"]:
                    _remove_peer_from_team_unlocked(_team_state, uid_str)
                await _team_member_leave(uid_str)
                raise
            except Exception as e:
                if gateway_ping_task: gateway_ping_task.cancel()
                print_error(f"[FUNC] TCP state {uid_str}: {e}")
                play_matches[:] = [m for m in play_matches if not m.done()]
                if writer:
                    try: writer.close(); await writer.wait_closed()
                    except Exception: pass
                if "Cache expired" in str(e):
                    print_warning(f"[FUNC] re-login {uid_str}")
                    break
                reconnect_count_total += 1
                reconnects += 1
                if reconnects > max_reconnects:
                    reconnects = 0
                    await asyncio.sleep(3)
                    continue
                await asyncio.sleep(bypass_human_reconnect_delay(reconnects))
            finally:
                _team_active["flag"] = False
                for tk in (team_coord_task, member_trigger_task):
                    if tk and not tk.done():
                        tk.cancel()
                        try: await tk
                        except (asyncio.CancelledError, Exception): pass
                if gateway_ping_task: gateway_ping_task.cancel()
                if writer:
                    try: writer.close(); await writer.wait_closed()
                    except Exception: pass
                async with _team_state["lock"]:
                    _remove_peer_from_team_unlocked(_team_state, uid_str)
                await _team_member_leave(uid_str)
                _team_active["flag"] = True
    except asyncio.CancelledError:
        for m in play_matches:
            if not m.done(): m.cancel()
        if play_matches: await asyncio.gather(*play_matches, return_exceptions=True)
        play_matches.clear()
        raise

# ═══════════════════════════ INFORMATIONAL ═══════════════════════════
async def informational(addrs, starter_packet, key, iv, region="ID", max_reconnects=3):
    reconnects = 0
    ip, port = addrs.split(":")
    while True:
        writer = None; ping_task = None
        try:
            rip = await resolve_host_cloudflare(ip)
            reader, writer = await asyncio.open_connection(rip, int(port))
            rs = writer.get_extra_info('socket')
            if rs: optimize_tcp_socket(rs)
            writer.write(bytes.fromhex(starter_packet)); await writer.drain()
            reconnects = 0
            try:
                ka = await send_keep_alive(region)
                if ka and not writer.is_closing():
                    writer.write(ka); await asyncio.wait_for(writer.drain(), timeout=3)
            except Exception: pass
            async def info_ka():
                ka = await send_keep_alive(region)
                while True:
                    await asyncio.sleep(bypass_ka_jitter(5.0))
                    try:
                        if writer and not writer.is_closing():
                            writer.write(ka); await writer.drain()
                    except Exception: break
            ping_task = asyncio.create_task(info_ka())
            info_buf = bytearray()
            while True:
                data = await reader.read(8192)
                if not data: raise ConnectionError("closed")
                info_buf.extend(data)
                for frame in pop_tcp_frames(info_buf):
                    fh = frame.hex()
                    if DEBUG_TEAM_PACKETS and len(frame) > 10 and not fh.startswith("0200"):
                        print_info(f"[INFO-IN] len={len(frame)} prefix={fh[:24]}")
        except asyncio.CancelledError:
            if ping_task: ping_task.cancel()
            if writer:
                try: writer.close(); await writer.wait_closed()
                except Exception: pass
            raise
        except Exception:
            if ping_task: ping_task.cancel()
            if writer:
                try: writer.close(); await writer.wait_closed()
                except Exception: pass
            reconnects += 1
            if reconnects > max_reconnects:
                await asyncio.sleep(3); reconnects = 0
            else: await asyncio.sleep(1)

# ═══════════════════════════ ACCOUNT HELPERS ═══════════════════════════
def _register_credentials(ad):
    try:
        acc_id = str(ad['account_id'])
        bot_state.account_credentials[acc_id] = ad
        if ad.get('auth_uid'): bot_state.account_credentials[str(ad['auth_uid'])] = ad
        if ad.get('auth_token'): bot_state.account_credentials[f"tok_{ad['auth_token'][:20]}"] = ad
    except Exception: pass

async def refresh_account_profile(ad_or_uid):
    try:
        if isinstance(ad_or_uid, str):
            uid = str(ad_or_uid); ad = bot_state.account_credentials.get(uid)
        else:
            ad = ad_or_uid; uid = str(ad.get('account_id')) if ad else "?"
        if not ad: return None
        url = ad.get('server_url'); token = ad.get('token')
        rel = ad.get('release_version'); payload = ad.get('login_payload_data')
        proxy_url = ad.get('proxy_url')
        if not (url and token and rel): return None
        acc_id = str(ad['account_id'])

        level = None
        exp = None
        likes = None
        nick = ""
        rank_score = None
        br_rank_id = None

        ps = await get_player_personal_show(acc_id, token, url, rel, proxy_url=proxy_url)
        if ps:
            level = ps.get("level")
            exp = ps.get("exp")
            likes = ps.get("likes")
            nick = ps.get("nickname") or ""
            rank_score = ps.get("rank_score")
            br_rank_id = ps.get("br_rank_id")

        if (level is None or exp is None) and payload:
            res = await send_getlogin(payload, url, token, rel, proxy_url=proxy_url)
            if res:
                rp, dd = res
                def _si(v, d):
                    try:
                        if v is None or v == "": return d
                        return int(v)
                    except Exception: return d
                if level is None: level = _si(get_proto_field(dd, 6, None), None)
                if exp is None: exp = _si(get_proto_field(dd, 7, None), None)
                if likes is None: likes = _si(get_proto_field(dd, 8, None), None)
                if not nick:
                    try: nick = rp.nickname or get_proto_field(dd, 4, "") or ""
                    except Exception: nick = ""

        if level is None and exp is None and rank_score is None: return None
        level = level if level is not None else int(ad.get('level') or 1)
        exp = exp if exp is not None else int(ad.get('exp') or 0)
        likes = likes if likes is not None else int(ad.get('likes') or 0)
        rank_score = rank_score if rank_score is not None else int(ad.get('rank_score') or 0)
        br_rank_id = br_rank_id if br_rank_id is not None else int(ad.get('br_rank_id') or 0)

        old_lv = 0; old_ex = 0
        try:
            if acc_id in bot_state.accounts:
                old_lv = int(bot_state.accounts[acc_id].get('level', 0) or 0)
                old_ex = int(bot_state.accounts[acc_id].get('current_exp', bot_state.accounts[acc_id].get('exp', 0)) or 0)
        except Exception: pass
        try: bot_state.update_exp(acc_id, exp, level, rank_score=rank_score, br_rank_id=br_rank_id)
        except Exception: pass
        if likes > 0 and acc_id in bot_state.accounts:
            bot_state.accounts[acc_id]["likes"] = likes
        if nick and acc_id in bot_state.accounts:
            bot_state.accounts[acc_id]["nickname"] = nick
        _update_cache_profile(ad, level, exp, rank_score=rank_score, br_rank_id=br_rank_id)
        ad['level'] = level; ad['exp'] = exp
        if rank_score > 0: ad['rank_score'] = rank_score
        if br_rank_id > 0: ad['br_rank_id'] = br_rank_id
        if likes > 0: ad['likes'] = likes
        if nick: ad['nickname'] = nick
        stats_store.sync_account(bot_state, acc_id)
        if old_lv > 0 and level > old_lv:
            print_success(f"[LEVEL UP] {acc_id}: {old_lv} -> {level}")
        elif old_ex != exp or rank_score > 0:
            print_success(f"[EXP] {acc_id} Lvl{level} +{max(0, exp - old_ex)} (Rank: {rank_score})")
        return {"level": level, "exp": exp, "rank_score": rank_score, "br_rank_id": br_rank_id}
    except Exception: return None

async def process_account_uid_pass(uid, password):
    dev = get_device_for_account(uid)
    proxy_url = proxy_pool.get_proxy_for_bot(str(uid))
    cached = cache_get(uid)
    if cached:
        cached.setdefault('device_profile', dev)
        if proxy_url:
            cached['proxy_url'] = proxy_url
        print_success(f"[CACHE] {uid} loaded | Device: {dev.get('model')}")
        acc_id = str(cached['account_id'])
        bot_state.register_account(uid=acc_id,
            nickname=cached.get('nickname', f"Player_{acc_id}"),
            region=cached.get('region', 'ID'),
            level=cached.get('level', 1), exp=cached.get('exp', 0),
            likes=cached.get('likes', 0), auth_uid=str(uid),
            rank_score=int(cached.get('rank_score', 0) or 0),
            br_rank_id=int(cached.get('br_rank_id', 0) or 0))
        _register_credentials(cached); return cached
    px_note = f" | Proxy: {mask_proxy_url(proxy_url)}" if proxy_url else ""
    print_info(f"[LOGIN] UID {uid} | Device: {dev.get('brand')} {dev.get('model')}{px_note}...")
    try:
        vc = await version_config(proxy_url=proxy_url)
        if not vc: return None
        rel, cv, su = vc
        tg = await get_access_token(uid, password, device_profile=dev, proxy_url=proxy_url)
        if not tg: return None
        oid, at, pf = tg
        lpd = await build_majorlogin_payload(oid, at, pf, cv, dev)
        if not lpd: return None
        mresp = await send_majorlogin(lpd, rel, su, proxy_url=proxy_url)
        if mresp is None: return None
        gl = await send_getlogin(lpd, mresp.url, mresp.token, rel, proxy_url=proxy_url)
        if gl is None: return None
        rp, dd = gl
        acc_id = str(mresp.account_id)
        level = int(get_proto_field(dd, 6, 1) or 1)
        exp = int(get_proto_field(dd, 7, 0) or 0)
        likes = int(get_proto_field(dd, 8, 0) or 0)
        nick = rp.nickname or get_proto_field(dd, 4, f"Player_{acc_id}")
        region = mresp.region or get_proto_field(dd, 3, "ID")
        rank_score = 0; br_rank_id = 0
        try:
            ps = await get_player_personal_show(acc_id, mresp.token, mresp.url, rel, proxy_url=proxy_url)
            if ps:
                if ps.get("level") is not None: level = int(ps["level"])
                if ps.get("exp") is not None: exp = int(ps["exp"])
                if ps.get("rank_score") is not None: rank_score = int(ps["rank_score"])
                if ps.get("br_rank_id") is not None: br_rank_id = int(ps["br_rank_id"])
                if ps.get("nickname"): nick = ps["nickname"]
        except Exception: pass
        bot_state.register_account(uid=acc_id, nickname=nick, region=region,
                                    level=level, exp=exp, likes=likes, auth_uid=str(uid),
                                    rank_score=rank_score, br_rank_id=br_rank_id)
        print_success(f"[OK] {acc_id} | {nick} | Lvl{level} | Rank:{rank_score} | {dev.get('model')} | BATTLE ROYALE")
        ad = {
            'account_id': mresp.account_id, 'nickname': nick, 'region': region,
            'level': level, 'exp': exp, 'likes': likes,
            'rank_score': rank_score, 'br_rank_id': br_rank_id,
            'open_id': oid, 'access_token': at, 'platform': str(pf),
            'token': mresp.token, 'server_time': mresp.server_time,
            'aes_ak': mresp.aes_ak, 'iv_i': mresp.iv_i,
            'functional_addrs': rp.functional_addrs or get_proto_field(dd, 14),
            'informational_addrs': rp.informational_addrs or get_proto_field(dd, 32),
            'release_version': rel, 'client_version': cv, 'server_url': mresp.url,
            'login_payload_data': lpd,
            'auth_type': 'guest', 'auth_uid': uid, 'auth_password': password,
            'device_profile': dev, 'proxy_url': proxy_url,
        }
        _register_credentials(ad); cache_set(uid, ad); return ad
    except Exception as e:
        print_error(f"process_account_uid_pass: {e}")
        traceback.print_exc(); return None

async def process_account_token(access_token):
    cache_key = f"tok_{access_token[:20]}"
    dev_pre = get_device_for_account(cache_key)
    cached = cache_get(cache_key)
    if cached:
        cached.setdefault('device_profile', dev_pre)
        acc_id = str(cached['account_id'])
        bot_state.register_account(uid=acc_id,
            nickname=cached.get('nickname', f"Player_{acc_id}"),
            region=cached.get('region', 'ID'),
            level=cached.get('level', 1), exp=cached.get('exp', 0),
            likes=cached.get('likes', 0), token=access_token,
            rank_score=int(cached.get('rank_score', 0) or 0),
            br_rank_id=int(cached.get('br_rank_id', 0) or 0))
        _register_credentials(cached); return cached
    print_info("[LOGIN] Token...")
    try:
        vc = await version_config()
        if not vc: return None
        rel, cv, su = vc
        import requests
        sfp = rotate_session_fingerprint(dev_pre)
        url = f"https://100067.connect.garena.com/oauth/token/inspect?token={access_token}"
        hdrs = {"User-Agent": sfp["msdk_inspect_ua"]}
        resp = await asyncio.to_thread(requests.get, url, headers=hdrs, timeout=10)
        d = resp.json()
        if 'error' in d: return None
        oid = d.get('open_id'); pf = d.get('platform', 4)
        if not oid: return None
        dev = get_device_for_account(oid)
        lpd = await build_majorlogin_payload(oid, access_token, str(pf), cv, dev)
        if not lpd: return None
        mresp = await send_majorlogin(lpd, rel, su)
        if mresp is None: return None
        gl = await send_getlogin(lpd, mresp.url, mresp.token, rel)
        if gl is None: return None
        rp, dd = gl
        acc_id = str(mresp.account_id)
        level = int(get_proto_field(dd, 6, 1) or 1)
        exp = int(get_proto_field(dd, 7, 0) or 0)
        likes = int(get_proto_field(dd, 8, 0) or 0)
        nick = rp.nickname or get_proto_field(dd, 4, f"Player_{acc_id}")
        region = mresp.region or get_proto_field(dd, 3, "ID")
        rank_score = 0; br_rank_id = 0
        try:
            ps = await get_player_personal_show(acc_id, mresp.token, mresp.url, rel)
            if ps:
                if ps.get("level") is not None: level = int(ps["level"])
                if ps.get("exp") is not None: exp = int(ps["exp"])
                if ps.get("rank_score") is not None: rank_score = int(ps["rank_score"])
                if ps.get("br_rank_id") is not None: br_rank_id = int(ps["br_rank_id"])
                if ps.get("nickname"): nick = ps["nickname"]
        except Exception: pass
        bot_state.register_account(uid=acc_id, nickname=nick, region=region,
                                    level=level, exp=exp, likes=likes, token=access_token,
                                    rank_score=rank_score, br_rank_id=br_rank_id)
        ad = {
            'account_id': mresp.account_id, 'nickname': nick, 'region': region,
            'level': level, 'exp': exp, 'likes': likes,
            'rank_score': rank_score, 'br_rank_id': br_rank_id,
            'open_id': oid, 'access_token': access_token, 'platform': str(pf),
            'token': mresp.token, 'server_time': mresp.server_time,
            'aes_ak': mresp.aes_ak, 'iv_i': mresp.iv_i,
            'functional_addrs': rp.functional_addrs or get_proto_field(dd, 14),
            'informational_addrs': rp.informational_addrs or get_proto_field(dd, 32),
            'release_version': rel, 'client_version': cv, 'server_url': mresp.url,
            'login_payload_data': lpd,
            'auth_type': 'token', 'auth_token': access_token,
            'device_profile': dev,
        }
        _register_credentials(ad); cache_set(cache_key, ad); return ad
    except Exception as e:
        print_error(f"process_account_token: {e}"); return None

async def run_account_worker(ad, label):
    acc_id = str(ad['account_id'])
    info_task = None; exp_task = None; ping_task = None
    try:
        reg = ad.get('region', 'ID')
        tcp_online = await build_tcp_startup_packet(
            ad['account_id'], ad['token'], ad['server_time'],
            ad['aes_ak'], ad['iv_i'], region=reg, typ='OnLine')
        tcp_chat = await build_tcp_startup_packet(
            ad['account_id'], ad['token'], ad['server_time'],
            ad['aes_ak'], ad['iv_i'], region=reg, typ='ChaT')
        info_task = asyncio.create_task(informational(ad['informational_addrs'], tcp_chat,
                                                      ad['aes_ak'], ad['iv_i'], region=reg))
        if ENABLE_HTTP_PING:
            ping_task = asyncio.create_task(ping_worker(acc_id, ad['token'], ad['release_version'], region=reg))
            print_success(f"[PING] Started {acc_id}")

        async def exp_refresher():
            try:
                f = bot_state.account_credentials.get(acc_id)
                if f: await refresh_account_profile(f)
            except Exception: pass
            while True:
                await asyncio.sleep(EXP_REFRESH_INTERVAL + random.uniform(-3.0, 3.0))
                try:
                    f = bot_state.account_credentials.get(acc_id)
                    if f: await refresh_account_profile(f)
                except Exception: pass
        exp_task = asyncio.create_task(exp_refresher())
        # ⭐ Always Battle Royale
        await functional_battle_royale(ad['functional_addrs'], tcp_online, ad['region'], ad['client_version'],
            ad['aes_ak'], ad['iv_i'], account_id=acc_id, account_data=ad,
            account_level=int(ad.get('level', 2) or 2))
    except asyncio.CancelledError: raise
    except Exception as e: print_error(f"run_account_worker {label}: {e}")
    finally:
        for t in (info_task, exp_task, ping_task):
            if t and not t.done(): t.cancel()
        for t in (info_task, exp_task, ping_task):
            if t:
                try: await t
                except Exception: pass

async def account_loop_guest(uid, password):
    """
    Human-like account loop for main.py with dynamic cluster pacing, proxy isolation, and quarantine protection.
    """
    uid_str = str(uid)
    bot_state.account_workers[uid_str] = asyncio.current_task()
    acc_id = None
    match_count = 0
    while True:
        try:
            is_q, rem_sec = quarantine_tracker.is_quarantined(uid_str)
            if is_q:
                try:
                    bot_state.update_status(uid_str, "QUARANTINED")
                    if acc_id: bot_state.update_status(acc_id, "QUARANTINED")
                except Exception: pass
                print_warning(f"[QUARANTINE] Bot {uid_str} isolated for {rem_sec}s (main.py)")
                await asyncio.sleep(min(rem_sec, 30))
                continue

            # Anti-cheat human login jitter
            await asyncio.sleep(random.uniform(3.0, 8.0))
            print_info(f"[LOGIN] Guest {uid}...")
            try: bot_state.update_status(uid_str, "CONNECTING")
            except Exception: pass

            ad = await process_account_uid_pass(uid, password)
            if not ad:
                newly_q, fail_n = quarantine_tracker.record_failure(uid_str, "Login failed in main.py")
                if newly_q:
                    rt_cfg = load_runtime_cluster_config()
                    print_error(f"[QUARANTINE] Bot {uid} hit {fail_n} failures → paused {rt_cfg['quarantineCooldownMin']}m")
                    try: bot_state.update_status(uid_str, "QUARANTINED")
                    except Exception: pass
                else:
                    print_error(f"[ANTI-BAN] Bot {uid} login failed ({fail_n}) in main.py, retrying...")
                    try: bot_state.update_status(uid_str, "ERROR")
                    except Exception: pass
                await asyncio.sleep(18.0)
                continue

            quarantine_tracker.record_success(uid_str)
            acc_id = str(ad['account_id'])
            bot_state.account_workers[acc_id] = asyncio.current_task()
            bot_state.auth_to_game_id[uid_str] = acc_id
            bot_state.game_to_auth_id[acc_id] = uid_str

            rt_cluster = load_runtime_cluster_config()

            if match_count > 0:
                cmin = float(rt_cluster.get("cooldownMinSec", 25.0))
                cmax = max(cmin, float(rt_cluster.get("cooldownMaxSec", 45.0)))
                match_cooldown = random.uniform(cmin, cmax)
                print_info(f"[CLUSTER:{rt_cluster['profile'].upper()}] Bot {uid} resting for {match_cooldown:.1f}s before next session...")
                try:
                    bot_state.update_status(uid_str, "RESTING")
                    bot_state.update_status(acc_id, "RESTING")
                except Exception: pass
                await asyncio.sleep(match_cooldown)

            if not _team_state.get("team_code") and TEAM_MODE:
                print_info(f"[TEAM/SOLO] Bot {uid} ready for squad/solo queue...")

            await run_account_worker(ad, uid)
            match_count += 1

            sessions_limit = int(rt_cluster.get("sessionsBeforeRest", 5))
            if match_count >= sessions_limit:
                rmin = int(rt_cluster.get("restMinSec", 150))
                rmax = max(rmin, int(rt_cluster.get("restMaxSec", 260)))
                rest_time = random.randint(rmin, rmax)
                print_info(f"[CLUSTER:{rt_cluster['profile'].upper()}] Bot {uid} completed {sessions_limit} sessions. Duty break for {rest_time}s...")
                try:
                    bot_state.update_status(uid_str, "RESTING")
                    if acc_id: bot_state.update_status(acc_id, "RESTING")
                except Exception: pass
                await asyncio.sleep(rest_time)
                match_count = 0

        except asyncio.CancelledError:
            print_warning(f"Worker {uid} stopped")
            try: bot_state.update_status(str(uid), "OFFLINE")
            except Exception: pass
            break
        except Exception as e:
            print_error(f"[LOOP ERROR] Bot {uid}: {e}")
            await asyncio.sleep(15.0)

async def account_loop_token(token):
    label = token[:10]
    while True:
        try:
            ad = await process_account_token(token)
            if not ad:
                print_error("Login token fail, retry 15s")
                await asyncio.sleep(15); continue
            acc_id = str(ad['account_id'])
            await run_account_worker(ad, acc_id)
            await asyncio.sleep(3)
        except asyncio.CancelledError:
            print_warning(f"Token {label} stopped"); break
        except Exception as e:
            print_error(f"Token error: {e}, retry 10s")
            await asyncio.sleep(10)

def load_accounts():
    accounts = []
    if os.path.exists(ACCOUNTS_FILE):
        try:
            with open(ACCOUNTS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list): accounts = data
        except Exception as e: print_error(f"load: {e}")
    if not accounts and FALLBACK_UID and FALLBACK_PASSWORD:
        accounts.append({"uid": FALLBACK_UID, "password": FALLBACK_PASSWORD})
    return accounts

# ═══════════════════════════ MAIN ═══════════════════════════
async def main():
    print_colored("=" * 60, Colors.CYAN)
    print_colored("  SachinDev X FFFZ — Squad Bot (Create/Invite/Accept/PK)", Colors.GREEN)
    print_colored("=" * 60, Colors.CYAN)
    print_info(f"Match interval: {START_MATCH_INTERVAL}s | Offline: {NEW_MATCH_DELAY}s")
    boot_mode = load_runtime_match_mode()
    print_info(f"Schedule: Guild Wars (Wed/Fri/Sat Asia/Dhaka) | Normal BR (Other 4 days) | Current={boot_mode['active_mode'].upper()}")
    if TEAM_MODE:
        print_success(f"[SQUAD] size={TEAM_SIZE} peer_wait={TEAM_PEER_WAIT_TIMEOUT}s")
        print_info(f"  invite_cycle={TEAM_INVITE_CYCLE_WAIT}s | max_time={TEAM_INVITE_MAX_TIME}s")
        print_info(f"  heartbeat={TEAM_HEARTBEAT_INTERVAL}s | final_wait={TEAM_FINAL_WAIT}s")
    print_colored("=" * 60, Colors.CYAN)

    try:
        stats_store.seed_bot_state(bot_state)
        await start_web_dashboard(host=WEB_HOST, port=WEB_PORT)
        print_success(f"Dashboard: http://localhost:{WEB_PORT}")
    except Exception as e: print_error(f"Dashboard: {e}")

    async def on_account_added(data):
        if "token" in data and data["token"]:
            t = str(data["token"]).strip()
            task = asyncio.create_task(account_loop_token(t))
            bot_state.account_workers[t[:10]] = task
        elif "uid" in data and "password" in data:
            u = str(data["uid"]).strip(); p = str(data["password"]).strip()
            task = asyncio.create_task(account_loop_guest(u, p))
            bot_state.account_workers[u] = task

    async def on_refresh_account(uid):
        await refresh_account_profile(uid)

    async def on_refresh_all():
        seen = set()
        refreshed = 0
        for ad in list(bot_state.account_credentials.values()):
            acc_id = str(ad.get("account_id") or "")
            if not acc_id or acc_id in seen:
                continue
            seen.add(acc_id)
            res = await refresh_account_profile(ad)
            if res:
                refreshed += 1
        stats_store.sync_all(bot_state)
        return refreshed

    try:
        bot_state.refresh_callbacks["on_account_added"] = on_account_added
        bot_state.refresh_callbacks["on_refresh_account"] = on_refresh_account
        bot_state.refresh_callbacks["on_refresh_all"] = on_refresh_all
    except Exception: pass

    accounts = load_accounts()
    if not accounts:
        print_warning(f"No accounts in {ACCOUNTS_FILE}. Add via dashboard.")
    for acc in accounts:
        if acc.get("token"):
            t = asyncio.create_task(account_loop_token(acc["token"]))
            bot_state.account_workers[acc["token"][:10]] = t
        elif acc.get("uid") and acc.get("password"):
            u = str(acc["uid"])
            t = asyncio.create_task(account_loop_guest(u, acc["password"]))
            bot_state.account_workers[u] = t

    try:
        while True: await asyncio.sleep(1)
    except (KeyboardInterrupt, asyncio.CancelledError):
        print_warning("Shutting down...")
        stats_store.sync_all(bot_state)
        for t in list(bot_state.account_workers.values()): t.cancel()
        await asyncio.gather(*bot_state.account_workers.values(), return_exceptions=True)
        stats_store.sync_all(bot_state)
        print_success("Closed.")

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print_warning("stopped")