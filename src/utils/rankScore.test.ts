import test from "node:test";
import assert from "node:assert/strict";
import {
  getBrRankTier,
  mergeBotStatsTelemetry,
  resolveAccountTelemetry,
} from "./rankScore";

test("getBrRankTier classifies unsynced and standard BR-Ranked score brackets accurately", () => {
  assert.deepEqual(
    getBrRankTier(0, 0),
    { tierKey: "unsynced", label: "সিঙ্ক বাকি", shortLabel: "--", rankScore: 0, isSynced: false }
  );
  assert.equal(getBrRankTier(0, 301).label, "Bronze I");
  assert.equal(getBrRankTier(1000).label, "Bronze I");
  assert.equal(getBrRankTier(1150).label, "Bronze II");
  assert.equal(getBrRankTier(1299).label, "Bronze III");
  assert.equal(getBrRankTier(1350).label, "Silver I");
  assert.equal(getBrRankTier(1650).label, "Gold I");
  assert.equal(getBrRankTier(2050).label, "Gold IV");
  assert.equal(getBrRankTier(2250).label, "Platinum II");
  assert.equal(getBrRankTier(2650).label, "Diamond I");
  assert.equal(getBrRankTier(3200).label, "Heroic");
  assert.equal(getBrRankTier(4500).label, "Master");
  assert.equal(getBrRankTier(6400).label, "Grandmaster");
});

test("mergeBotStatsTelemetry retains persisted EXP, matches, level and rank_score when bot is stopped or rebooting", () => {
  const accountsList = [
    { uid: "8496473450", region: "BD" },
    { uid: "8496473912", region: "BD" },
  ];

  const persistedStats = {
    total_matches: 7,
    total_gained_exp: 1420,
    accounts: {
      "8496473450": {
        uid: "8496473450",
        nickname: "FFFZ_3450",
        level: 4,
        exp: 680,
        initial_exp: 120,
        gained_exp: 560,
        matches: 4,
        rank_score: 1380,
      },
      "8496473912": {
        uid: "8496473912",
        nickname: "FFFZ_3912",
        level: 3,
        exp: 960,
        initial_exp: 100,
        gained_exp: 860,
        matches: 3,
        rank_score: 1210,
      },
    },
  };

  const mergedStopped = mergeBotStatsTelemetry({
    accountsList,
    liveStats: null,
    persistedStats,
    isRunning: false,
    uptime: 0,
  });

  assert.equal(mergedStopped.total_matches, 7);
  assert.equal(mergedStopped.total_gained_exp, 1420);
  assert.equal(mergedStopped.accounts[0].level, 4);
  assert.equal(mergedStopped.accounts[0].rank_score, 1380);
  assert.equal(mergedStopped.accounts[0].rank_tier, "Silver I");
  assert.equal(mergedStopped.accounts[0].matches, 4);
  assert.equal(mergedStopped.accounts[0].status, "OFFLINE");
});

test("mergeBotStatsTelemetry matches by auth_uid when Garena game account_id differs from auth_uid", () => {
  const accountsList = [{ uid: "8496473450", region: "BD" }];
  const liveStats = {
    total_matches: 2,
    total_gained_exp: 350,
    accounts: [
      {
        uid: "9900112233",
        auth_uid: "8496473450",
        nickname: "BotLeader",
        level: 5,
        exp: 1250,
        gained_exp: 350,
        matches_played: 2,
        rank_score: 1620,
        status: "IN_MATCH (TEAM)",
      },
    ],
  };

  const merged = mergeBotStatsTelemetry({
    accountsList,
    liveStats,
    persistedStats: null,
    isRunning: true,
    uptime: 1800,
  });

  assert.equal(merged.total_matches, 2);
  assert.equal(merged.total_gained_exp, 350);
  assert.equal(merged.accounts[0].level, 5);
  assert.equal(merged.accounts[0].rank_score, 1620);
  assert.equal(merged.accounts[0].rank_tier, "Gold I");
  assert.equal(merged.accounts[0].matches, 2);
  assert.equal(merged.accounts[0].status, "IN_MATCH (TEAM)");
});

test("resolveAccountTelemetry synchronizes card telemetry from statsAccounts", () => {
  const acc = { uid: "8496473450", region: "BD" };
  const statsAccounts = [
    {
      uid: "8496473450",
      level: 7,
      exp: 3100,
      gained_exp: 420,
      matches: 5,
      rank_score: 2650,
    },
  ];
  const resolved = resolveAccountTelemetry(acc, 0, statsAccounts, []);
  assert.equal(resolved.level, 7);
  assert.equal(resolved.rank_score, 2650);
  assert.equal(resolved.rank_tier, "Diamond I");
  assert.equal(resolved.gained_exp, 420);
  assert.equal(resolved.matches, 5);
});
