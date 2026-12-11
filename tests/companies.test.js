const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const api = require("../assets/companies.js");

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, "../config/rules.json"), "utf8"));

test("normalizes company names and search terms", () => {
  assert.equal(api.normName(" 新征程（杭州） "), api.normName("新征程(杭州)"));
  assert.equal(api.matchName("郑州大学", api.queryGroups("郑州 大学")), true);
  assert.equal(api.matchName("郑州学院", api.queryGroups("郑州 大学")), false);
  assert.equal(api.matchName("深圳码隆智能科技有限公司", api.queryGroups("码隆|求是")), true);
  assert.equal(api.matchName("郑州大学", api.queryGroups("码隆,求是")), false);
  assert.equal(api.matchName({ name: "测试公司（北京）", aliases: [] }, api.queryGroups("测试公司(北京)")), true);
});

test("reads agency names from titles and skips lookalikes", () => {
  assert.equal(
    api.agencyFromTitle("浙江求是招标代理有限公司关于杭州职业技术大学传感器检测实验室采购项目的公开招标公告"),
    "浙江求是招标代理有限公司"
  );
  assert.equal(
    api.agencyFromTitle("新征程(杭州)招标代理有限公司关于2026年平阳县探究式科学空间—实验室人工智能设备的公开招标公告"),
    "新征程(杭州)招标代理有限公司"
  );
  assert.equal(
    api.agencyFromTitle("台州嘉亿招标代理有限责任公司关于某中学实验室设备采购的公开招标公告"),
    "台州嘉亿招标代理有限责任公司"
  );
  assert.equal(
    api.agencyFromTitle("广西阳嘉招标代理有限公司广西大学药物毒理实验室一期续建设备采购招标公告"),
    "广西阳嘉招标代理有限公司"
  );
  assert.equal(
    api.agencyFromTitle("［江西省公共资源交易平台］赣州市启航招标代理有限公司关于江西省兴国平川中学实验室设备项目的询价采购公告"),
    "赣州市启航招标代理有限公司"
  );
  assert.equal(
    api.agencyFromTitle("上饶市康宏招标采购代理有限公司关于某小学数字化实验室采购的公开招标公告"),
    "上饶市康宏招标采购代理有限公司"
  );
  assert.equal(api.agencyFromTitle("紫金山实验室年度专利代理服务采购中标公告"), "");
  assert.equal(api.agencyFromTitle("某学校项目招标代理有限公司关于采购的公开招标公告"), "");
  assert.equal(api.agencyFromTitle(""), "");
});

test("aggregates buyer, winner and agency without double counting", () => {
  const items = [
    {
      id: "1",
      title: "浙江求是招标代理有限公司关于郑州大学人工智能实验室采购项目的公开招标公告",
      buyer: "郑州大学",
      winner: "",
      publish_date: "2026-12-01",
      province: "河南",
      city: "郑州",
      region: "henan",
      budget: 100000,
      keywords: ["人工智能实验室"],
      url: "https://example.com/1",
      type_hint: "招标公告",
      source: "测试来源"
    },
    {
      id: "2",
      title: "郑州大学结果公告",
      buyer: "郑州大学",
      winner: "深圳码隆智能科技有限公司",
      publish_date: "2026-11-01",
      province: "河南",
      region: "henan",
      budget: null,
      keywords: [],
      url: "https://example.com/2",
      type_hint: "中标结果",
      source: "测试来源"
    },
    {
      id: "3",
      title: "测试公司（北京）实验室设备采购公告",
      buyer: "测试公司（北京）",
      winner: "",
      publish_date: "2026-10-01",
      province: "北京",
      region: "national",
      keywords: [],
      url: "https://example.com/3",
      type_hint: "招标公告"
    },
    {
      id: "4",
      title: "另一条公告",
      buyer: "测试公司(北京)",
      winner: "",
      publish_date: "2026-10-02",
      province: "北京",
      region: "national",
      keywords: [],
      url: "https://example.com/4",
      type_hint: "招标公告"
    },
    {
      id: "5",
      title: "浙江求是招标代理有限公司关于项目的公开招标公告",
      buyer: "浙江求是招标代理有限公司",
      winner: "",
      publish_date: "2026-09-01",
      province: "浙江",
      region: "national",
      keywords: [],
      url: "https://example.com/5",
      type_hint: "招标公告"
    }
  ];
  const companies = api.buildCompanies(items, rules);
  const zhengzhou = companies.find((c) => c.key === api.normName("郑州大学"));
  assert.equal(zhengzhou.count, 2);
  assert.equal(zhengzhou.roles["采购人"], 2);
  assert.equal(zhengzhou.roles["中标人"], undefined);
  assert.equal(zhengzhou.latest, "2026-12-01");
  assert.equal(zhengzhou.earliest, "2026-11-01");
  assert.equal(zhengzhou.notices[0].date, "2026-12-01");
  assert.deepEqual(zhengzhou.notices[0].lines, ["ai"]);
  assert.equal(zhengzhou.notices[0].ntype, "tender");
  assert.equal(zhengzhou.notices[1].ntype, "award");
  assert.equal(zhengzhou.regions["河南·郑州"], 1);
  assert.equal(zhengzhou.regions["河南"], 1);
  assert.equal(zhengzhou.legalPerson, undefined);

  const qiushi = companies.find((c) => c.key === api.normName("浙江求是招标代理有限公司"));
  assert.equal(qiushi.count, 2);
  assert.equal(qiushi.roles["代理机构"], 2);
  assert.equal(qiushi.roles["采购人"], 1);
  const both = qiushi.notices.find((n) => n.id === "5");
  assert.deepEqual(both.roles, ["采购人", "代理机构"]);

  const winner = companies.find((c) => c.name === "深圳码隆智能科技有限公司");
  assert.equal(winner.count, 1);
  assert.equal(winner.roles["中标人"], 1);

  const merged = companies.find((c) => c.key === api.normName("测试公司(北京)"));
  assert.equal(merged.count, 2);
  assert.equal(merged.aliases.length, 1);
});

test("live tender file stays consistent and does not invent registry fields", () => {
  const items = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/tenders.json"), "utf8")).items;
  const companies = api.buildCompanies(items, rules);
  assert.ok(companies.length > 1000);
  const seen = new Set();
  for (const co of companies) {
    assert.equal(co.notices.length, co.count);
    assert.ok(co.name);
    assert.equal(seen.has(co.key), false);
    seen.add(co.key);
    assert.equal(co.legalPerson, undefined);
    assert.equal(co.capital, undefined);
    assert.equal(co.creditCode, undefined);
    for (const n of co.notices) {
      for (const role of n.roles) assert.ok(["采购人", "中标人", "代理机构"].includes(role));
    }
  }
  function expected(name) {
    const key = api.normName(name);
    return items.filter((it) =>
      api.normName(it.buyer) === key ||
      api.normName(it.winner) === key ||
      api.normName(api.agencyFromTitle(it.title)) === key
    ).length;
  }
  for (const name of ["郑州大学", "浙江求是招标代理有限公司", "深圳码隆智能科技有限公司"]) {
    const n = expected(name);
    if (!n) continue;
    const co = companies.find((c) => c.key === api.normName(name));
    assert.ok(co, name);
    assert.equal(co.count, n, name);
  }
  let agencyChecked = 0;
  for (const it of items) {
    const name = api.agencyFromTitle(it.title || "");
    if (!name) continue;
    agencyChecked += 1;
    assert.ok(name.includes("代理"), name);
    assert.ok(name.endsWith("公司"), name);
    assert.ok(!name.includes("项目"), name);
    assert.ok(!name.includes("公告"), name);
    assert.ok(name.length <= 40, name);
  }
  assert.ok(agencyChecked > 100);
});
