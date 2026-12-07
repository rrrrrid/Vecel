import test from "node:test";
import assert from "node:assert/strict";
import { normalizeApiBase, resolveApiBase, buildApiUrl } from "./api";

test("normalizeApiBase strips trailing slashes and validates http/https", () => {
  assert.equal(normalizeApiBase("https://my-api.onrender.com/"), "https://my-api.onrender.com");
  assert.equal(normalizeApiBase("  http://127.0.0.1:3000///  "), "http://127.0.0.1:3000");
  assert.equal(normalizeApiBase("https://api.example.com/v1/"), "https://api.example.com/v1");
  assert.equal(normalizeApiBase("javascript:alert(1)"), "");
  assert.equal(normalizeApiBase("not a url"), "");
  assert.equal(normalizeApiBase(""), "");
});

test("resolveApiBase respects priority: query > storage > env > empty", () => {
  assert.equal(
    resolveApiBase({
      queryApi: "https://q.onrender.com/",
      storedBase: "https://s.onrender.com",
      envBase: "https://e.onrender.com",
    }),
    "https://q.onrender.com"
  );
  assert.equal(
    resolveApiBase({
      storedBase: "https://s.onrender.com/",
      envBase: "https://e.onrender.com",
    }),
    "https://s.onrender.com"
  );
  assert.equal(
    resolveApiBase({
      envBase: "https://e.onrender.com/",
    }),
    "https://e.onrender.com"
  );
  assert.equal(resolveApiBase({}), "");
});

test("buildApiUrl joins normalized base and path without double slashes", () => {
  assert.equal(
    buildApiUrl("/api/config", "https://my-api.onrender.com/"),
    "https://my-api.onrender.com/api/config"
  );
  assert.equal(
    buildApiUrl("api/health", "https://my-api.onrender.com"),
    "https://my-api.onrender.com/api/health"
  );
  assert.equal(buildApiUrl("/api/logs/stream", ""), "/api/logs/stream");
});
