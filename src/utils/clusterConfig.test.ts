import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CLUSTER_CONFIG,
  applyClusterPreset,
  normalizeClusterConfig,
  validateProxyUrl,
  maskProxyUrl,
  sanitizeProxies,
  estimateClusterOutput,
} from "./clusterConfig.ts";

test("applyClusterPreset and normalizeClusterConfig enforce safe bounds", () => {
  const bal = applyClusterPreset("balanced", {
    autoReplaceBanned: true,
    proxyRotationMode: "per_account",
  });
  assert.equal(bal.profile, "balanced");
  assert.equal(bal.autoReplaceBanned, true);
  assert.equal(bal.proxyRotationMode, "per_account");
  assert.equal(bal.cooldownMinSec, 16);

  const clamped = normalizeClusterConfig({
    profile: "high_yield",
    cooldownMinSec: 50,
    cooldownMaxSec: 10, // should clamp up to >= cooldownMinSec
    sessionsBeforeRest: 99, // clamps to 30
    consecFailQuarantine: 1, // clamps to 2
  });
  assert.equal(clamped.cooldownMinSec, 50);
  assert.equal(clamped.cooldownMaxSec, 50);
  assert.equal(clamped.sessionsBeforeRest, 30);
  assert.equal(clamped.consecFailQuarantine, 2);
  assert.equal(DEFAULT_CLUSTER_CONFIG.profile, "ultra_safe");
});

test("validateProxyUrl accepts public proxies and blocks SSRF/loopback/private hosts", () => {
  const okHttp = validateProxyUrl("http://user1:secret123@45.77.12.34:8080");
  assert.equal(okHttp.valid, true);
  assert.equal(okHttp.protocol, "http");
  assert.equal(okHttp.host, "45.77.12.34:8080");

  const okSocks = validateProxyUrl("socks5h://proxy.example.com:1080");
  assert.equal(okSocks.valid, true);
  assert.equal(okSocks.protocol, "socks5");
  assert.equal(okSocks.normalized, "socks5://proxy.example.com:1080");

  // SSRF / Private IP blocks
  for (const bad of [
    "http://127.0.0.1:8080",
    "http://localhost:3000",
    "http://169.254.169.254:80",
    "http://10.0.0.5:3128",
    "http://192.168.1.10:8080",
    "http://172.16.5.4:8080",
    "http://[::1]:8080",
    "ftp://45.77.12.34:21",
    "http://45.77.12.34", // missing port
  ]) {
    const res = validateProxyUrl(bad);
    assert.equal(res.valid, false, `Expected ${bad} to be rejected`);
  }
});

test("maskProxyUrl hides password and sanitizeProxies deduplicates", () => {
  assert.equal(
    maskProxyUrl("http://myuser:supersecret@103.45.22.10:9000"),
    "http://myuser:****@103.45.22.10:9000"
  );
  assert.equal(
    maskProxyUrl("socks5://103.45.22.10:1080"),
    "socks5://103.45.22.10:1080"
  );

  const { proxies, errors } = sanitizeProxies([
    { url: "http://u:p@45.10.20.30:8080", label: "BD-1", region: "bd" },
    { url: "http://u:p@45.10.20.30:8080", label: "Dup" },
    { url: "http://127.0.0.1:8080", label: "BadLocal" },
  ]);
  assert.equal(proxies.length, 1);
  assert.equal(proxies[0].region, "BD");
  assert.equal(errors.length, 1);
});

test("estimateClusterOutput reflects squad IP isolation accurately", () => {
  const iso = estimateClusterOutput(16, 4, "ultra_safe");
  assert.equal(iso.squadCount, 4);
  assert.equal(iso.botsPerIp, 4);
  assert.equal(iso.ipIsolationLevel, "isolated");
  assert.ok(iso.estimatedDailyGloryMax > iso.estimatedDailyGloryMin);

  const single = estimateClusterOutput(16, 0, "balanced");
  assert.equal(single.ipIsolationLevel, "single_ip");
  assert.equal(single.botsPerIp, 16);
});
