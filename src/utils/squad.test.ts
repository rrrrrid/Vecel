import test from "node:test";
import assert from "node:assert/strict";
import {
  SQUAD_SIZE,
  getSquadAssignment,
  partitionIntoSquads,
  getActiveRunningCount,
  clampBotGenerationCount,
  getEffectiveBotGuildId,
  isBotJoinedGuild,
  buildGuildFolders,
  filterAccountsForGuild,
} from "./squad.ts";

test("getSquadAssignment distributes 10 bots across 3 squads cleanly", () => {
  const assignments = Array.from({ length: 10 }, (_, idx) => getSquadAssignment(idx, SQUAD_SIZE));

  assert.equal(assignments[0].squadNumber, 1);
  assert.equal(assignments[0].isLeader, true);
  assert.equal(assignments[3].squadNumber, 1);
  assert.equal(assignments[3].isLeader, false);

  assert.equal(assignments[4].squadNumber, 2);
  assert.equal(assignments[4].isLeader, true);
  assert.equal(assignments[4].slotInSquad, 1);

  assert.equal(assignments[8].squadNumber, 3);
  assert.equal(assignments[8].isLeader, true);
  assert.equal(assignments[9].squadNumber, 3);
  assert.equal(assignments[9].slotInSquad, 2);
});

test("partitionIntoSquads groups 20 bots into 5 full squads of 4", () => {
  const bots = Array.from({ length: 20 }, (_, i) => `bot_${i + 1}`);
  const squads = partitionIntoSquads(bots);

  assert.equal(squads.length, 5);
  assert.ok(squads.every((sq) => sq.length === 4));
  assert.equal(squads[4][3], "bot_20");
});

test("getActiveRunningCount never caps active bots at 4", () => {
  assert.equal(getActiveRunningCount(10, true, false), 10);
  assert.equal(getActiveRunningCount(20, true, false), 20);
  assert.equal(getActiveRunningCount(6, false, false), 0);
  assert.equal(getActiveRunningCount(0, false, true, 10), 10);
});

test("clampBotGenerationCount allows up to 50 bots including exact custom counts like 8, 10, 15, 20", () => {
  assert.equal(clampBotGenerationCount(8), 8);
  assert.equal(clampBotGenerationCount(10), 10);
  assert.equal(clampBotGenerationCount("15"), 15);
  assert.equal(clampBotGenerationCount("20"), 20);
  assert.equal(clampBotGenerationCount(100), 50);
  assert.equal(clampBotGenerationCount(undefined), 4);
  assert.equal(clampBotGenerationCount(-5), 4);
});

test("buildGuildFolders groups bots accurately across multiple guilds and tracks joined checkmarks", () => {
  const accounts = [
    { uid: "101", clan_id: "3100001", guild_joined: true, joined_guild_id: "3100001" },
    { uid: "102", clan_id: "3100001", guild_joined: true, joined_guild_id: "3100001" },
    { uid: "103", clan_id: "3100001", guild_joined: false },
    { uid: "201", clan_id: "3200002", guild_joined: true, joined_guild_id: "3200002" },
    { uid: "202", clan_id: "3200002" },
    { uid: "301" },
  ];

  const folders = buildGuildFolders(
    accounts,
    [
      { id: "3100001", label: "Main Squad Guild" },
      { id: "3200002", label: "Second Guild" },
      { id: "3300003", label: "Empty Guild" },
    ],
    "3100001"
  );

  assert.equal(folders.length, 4);

  const f1 = folders.find((f) => f.guildId === "3100001")!;
  assert.equal(f1.label, "Main Squad Guild");
  assert.equal(f1.totalBots, 3);
  assert.equal(f1.joinedBots, 2);
  assert.equal(f1.pendingBots, 1);
  assert.equal(f1.squadsCount, 1);

  const f2 = folders.find((f) => f.guildId === "3200002")!;
  assert.equal(f2.totalBots, 2);
  assert.equal(f2.joinedBots, 1);
  assert.equal(f2.pendingBots, 1);

  const f3 = folders.find((f) => f.guildId === "3300003")!;
  assert.equal(f3.totalBots, 0);

  const unassigned = folders.find((f) => f.guildId === "UNASSIGNED")!;
  assert.equal(unassigned.isUnassigned, true);
  assert.equal(unassigned.totalBots, 1);

  assert.equal(isBotJoinedGuild(accounts[0], "3100001"), true);
  assert.equal(isBotJoinedGuild(accounts[0], "3200002"), false);
  assert.equal(isBotJoinedGuild(accounts[2], "3100001"), false);
  assert.equal(getEffectiveBotGuildId(accounts[5]), "");

  assert.equal(filterAccountsForGuild(accounts, "ALL").length, 6);
  assert.equal(filterAccountsForGuild(accounts, "3100001").length, 3);
  assert.equal(filterAccountsForGuild(accounts, "3200002").length, 2);
  assert.equal(filterAccountsForGuild(accounts, "UNASSIGNED").length, 1);
});

