import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GUILD_WARS_CONFIG,
  evaluateGuildWarsSchedule,
  normalizeGuildWarsConfig,
  resolvePlaylistForLevel,
} from "./guildWarsSchedule.ts";

describe("Weekly Guild Wars Auto-Schedule (Bangladesh Time UTC+6)", () => {
  it("runs Guild Wars on Wednesday, Friday, Saturday and Normal BR on other 4 days", () => {
    // 2026-11-22 is Sunday in Asia/Dhaka at 12:00 PM (UTC 06:00)
    const cases: Array<{ isoUtc: string; expectedMode: "guild_wars" | "normal"; expectedDay: number }> = [
      { isoUtc: "2026-11-22T06:00:00Z", expectedMode: "normal", expectedDay: 0 }, // Sunday
      { isoUtc: "2026-11-23T06:00:00Z", expectedMode: "normal", expectedDay: 1 }, // Monday
      { isoUtc: "2026-11-24T06:00:00Z", expectedMode: "normal", expectedDay: 2 }, // Tuesday
      { isoUtc: "2026-11-25T06:00:00Z", expectedMode: "guild_wars", expectedDay: 3 }, // Wednesday
      { isoUtc: "2026-11-26T06:00:00Z", expectedMode: "normal", expectedDay: 4 }, // Thursday
      { isoUtc: "2026-11-27T06:00:00Z", expectedMode: "guild_wars", expectedDay: 5 }, // Friday
      { isoUtc: "2026-11-28T06:00:00Z", expectedMode: "guild_wars", expectedDay: 6 }, // Saturday
    ];

    for (const tc of cases) {
      const res = evaluateGuildWarsSchedule(DEFAULT_GUILD_WARS_CONFIG, new Date(tc.isoUtc));
      assert.equal(res.clock.dayIndex, tc.expectedDay, `day index mismatch for ${tc.isoUtc}`);
      assert.equal(res.activeMode, tc.expectedMode, `mode mismatch for ${tc.isoUtc}`);
    }
  });

  it("handles UTC to Asia/Dhaka midnight transitions accurately", () => {
    // Tuesday 19:00 UTC == Wednesday 01:00 Asia/Dhaka -> Guild Wars!
    const tueUtcIsWedDhaka = new Date("2026-11-24T19:00:00Z");
    const wedRes = evaluateGuildWarsSchedule(DEFAULT_GUILD_WARS_CONFIG, tueUtcIsWedDhaka);
    assert.equal(wedRes.clock.dayIndex, 3);
    assert.equal(wedRes.activeMode, "guild_wars");

    // Wednesday 18:30 UTC == Thursday 00:30 Asia/Dhaka -> Normal!
    const wedUtcIsThuDhaka = new Date("2026-11-25T18:30:00Z");
    const thuRes = evaluateGuildWarsSchedule(DEFAULT_GUILD_WARS_CONFIG, wedUtcIsThuDhaka);
    assert.equal(thuRes.clock.dayIndex, 4);
    assert.equal(thuRes.activeMode, "normal");
  });

  it("enforces time windows and overnight wrap windows properly", () => {
    const windowCfg = normalizeGuildWarsConfig({
      days: [3, 5, 6],
      startTime: "19:00",
      endTime: "23:00",
      gwStartCode: 777,
      gwLobbyCode: 222,
      gwModeId: 12,
      gwMapId: 4,
    });

    // Wednesday 18:59 Dhaka (12:59 UTC) -> Normal
    const beforeWindow = evaluateGuildWarsSchedule(windowCfg, new Date("2026-11-25T12:59:00Z"));
    assert.equal(beforeWindow.activeMode, "normal");
    assert.equal(beforeWindow.startCode, 410);

    // Wednesday 20:00 Dhaka (14:00 UTC) -> Guild Wars with custom codes
    const insideWindow = evaluateGuildWarsSchedule(windowCfg, new Date("2026-11-25T14:00:00Z"));
    assert.equal(insideWindow.activeMode, "guild_wars");
    assert.equal(insideWindow.startCode, 777);
    assert.equal(insideWindow.lobbyCode, 222);
    assert.equal(insideWindow.modeId, 12);
    assert.equal(insideWindow.mapId, 4);

    // Overnight window Friday 21:00 -> Saturday 02:00
    const overnightCfg = normalizeGuildWarsConfig({
      days: [5],
      startTime: "21:00",
      endTime: "02:00",
    });
    // Saturday 01:15 Dhaka (Friday 19:15 UTC) -> Active from Friday's overnight schedule
    const satEarly = evaluateGuildWarsSchedule(overnightCfg, new Date("2026-11-27T19:15:00Z"));
    assert.equal(satEarly.activeMode, "guild_wars");
    // Saturday 03:00 Dhaka (Friday 21:00 UTC) -> Ended
    const satLate = evaluateGuildWarsSchedule(overnightCfg, new Date("2026-11-27T21:00:00Z"));
    assert.equal(satLate.activeMode, "normal");
  });

  it("honors manual overrides and disabled state", () => {
    const mondayUtc = new Date("2026-11-23T06:00:00Z"); // Monday 12:00 Dhaka
    const fridayUtc = new Date("2026-11-27T06:00:00Z"); // Friday 12:00 Dhaka

    const forcedGw = evaluateGuildWarsSchedule({ overrideMode: "guild_wars" }, mondayUtc);
    assert.equal(forcedGw.activeMode, "guild_wars");
    assert.equal(forcedGw.reason, "override_guild_wars");

    const forcedNormal = evaluateGuildWarsSchedule({ overrideMode: "normal" }, fridayUtc);
    assert.equal(forcedNormal.activeMode, "normal");
    assert.equal(forcedNormal.reason, "override_normal");

    const disabled = evaluateGuildWarsSchedule({ enabled: false, overrideMode: "auto" }, fridayUtc);
    assert.equal(disabled.activeMode, "normal");
    assert.equal(disabled.reason, "disabled");
  });

  it("normalizes malformed inputs and hex payloads safely", () => {
    const norm = normalizeGuildWarsConfig({
      days: [3, 9, -1, 5, 5],
      startTime: "99:99",
      endTime: "bad",
      gwStartCode: -5,
      gwCustomStartHex: "08 01-12:ab xyz",
    });
    assert.deepEqual(norm.days, [3, 5]);
    assert.equal(norm.startTime, "00:00");
    assert.equal(norm.endTime, "23:59");
    assert.equal(norm.gwStartCode, 410);
    assert.equal(norm.gwCustomStartHex, ""); // invalid hex stripped cleanly

    const validHex = normalizeGuildWarsConfig({ gwCustomStartHex: "08 01-12:ab" });
    assert.equal(validHex.gwCustomStartHex, "080112ab");
  });

  it("resolves Clash Squad (15) & Lone Wolf (43) playlists by account level", () => {
    const fallbackPlaylist = normalizeGuildWarsConfig({ gamePlaylist: "invalid_mode" as any });
    assert.equal(fallbackPlaylist.gamePlaylist, "auto_glory");

    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "auto_glory" }, 1).modeId, 15);
    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "auto_glory" }, 2).resolvedPlaylist, "clash_squad");
    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "auto_glory" }, 3).modeId, 43);
    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "auto_glory" }, 10).resolvedPlaylist, "lone_wolf");

    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "clash_squad" }, 12).modeId, 15);
    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "clash_squad" }, 12).isSoloFastMode, true);

    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "lone_wolf" }, 1).modeId, 43);
    assert.equal(resolvePlaylistForLevel({ gamePlaylist: "lone_wolf" }, 1).isSoloFastMode, true);

    const br = resolvePlaylistForLevel({ gamePlaylist: "br_squad" }, 8);
    assert.equal(br.resolvedPlaylist, "br_squad");
    assert.equal(br.isSoloFastMode, false);
    assert.equal(br.modeId, 1);

    const brNormal = evaluateGuildWarsSchedule({
      gamePlaylist: "br_normal",
      overrideMode: "guild_wars",
      gwStartCode: 777,
    });
    assert.equal(brNormal.isFastGloryMode, false);
    assert.equal(brNormal.isGuildWars, false);
    assert.equal(brNormal.lobbyCode, 123);
    assert.equal(brNormal.startCode, 410);
    assert.equal(brNormal.modeId, 1);

    const brRanked = evaluateGuildWarsSchedule(
      {
        gamePlaylist: "br_ranked",
        overrideMode: "normal",
        enabled: false,
        gwLobbyCode: 245,
        gwStartCode: 888,
        gwModeId: 12,
        gwMapId: 4,
      },
      new Date("2026-11-23T06:00:00Z") // Monday (non-GW day) still activates strict BR Ranked
    );
    assert.equal(brRanked.isFastGloryMode, false);
    assert.equal(brRanked.isGuildWars, true);
    assert.equal(brRanked.activeMode, "guild_wars");
    assert.equal(brRanked.lobbyCode, 245);
    assert.equal(brRanked.startCode, 888);
    assert.equal(brRanked.modeId, 12);
    assert.equal(brRanked.mapId, 4);

    const brRankedDefault = evaluateGuildWarsSchedule({ gamePlaylist: "br_ranked" });
    assert.equal(brRankedDefault.activeModeLabelBn, "BR Ranked (Auto)");
    assert.equal(brRankedDefault.nextWindowLabelBn, "সব বট অটো BR Ranked মোডে খেলবে");
  });
});
