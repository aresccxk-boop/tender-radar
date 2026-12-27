(function (factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document !== "undefined") boot(api);
})(function () {
  "use strict";

  var ROLE_ORDER = ["采购人", "中标人", "代理机构"];
  var AGENCY_KEYS = ["招投标代理", "招标代理", "采购代理"];

  function normName(s) {
    return String(s || "")
      .replace(/\s+/g, "")
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .replace(/[·•]/g, "")
      .toLowerCase();
  }

  function isNameChar(ch) {
    return (ch >= "\u4e00" && ch <= "\u9fff") ||
      ch === "（" || ch === "）" || ch === "(" || ch === ")" ||
      (ch >= "0" && ch <= "9") ||
      (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") ||
      ch === "·";
  }

  function companyEnd(rest) {
    var i = 0;
    while (i < rest.length && i <= 12) {
      if (rest.slice(i, i + 2) === "公司") return i + 2;
      if (!isNameChar(rest.charAt(i))) return 0;
      i += 1;
    }
    return 0;
  }

  function trimHead(name) {
    var cut = 0;
    var words = ["项目", "公告", "关于", "发布"];
    for (var w = 0; w < words.length; w++) {
      var at = name.lastIndexOf(words[w]);
      if (at >= 0 && at + words[w].length > cut) cut = at + words[w].length;
    }
    return name.slice(cut);
  }

  function agencyFromTitle(title) {
    var text = String(title || "").replace(/^[［【\[][^］】\]]{1,40}[］】\]]/, "");
    text = text.replace(/\s+/g, "");
    var best = "";
    for (var k = 0; k < AGENCY_KEYS.length; k++) {
      var key = AGENCY_KEYS[k];
      var start = 0;
      while (start < text.length) {
        var i = text.indexOf(key, start);
        if (i < 0) break;
        var j = i;
        while (j > 0 && isNameChar(text.charAt(j - 1))) j -= 1;
        var endRel = companyEnd(text.slice(i + key.length));
        if (endRel > 0 && i - j >= 2) {
          var name = trimHead(text.slice(j, i + key.length + endRel));
          var at = name.lastIndexOf(key);
          if (
            at >= 2 &&
            name.length >= 6 &&
            name.length <= 40 &&
            name.indexOf("代理") >= 0 &&
            name.slice(-2) === "公司" &&
            name.indexOf("项目") < 0 &&
            name.indexOf("公告") < 0
          ) {
            if (name.length > best.length) best = name;
          }
        }
        start = i + key.length;
      }
    }
    return best;
  }

  function cleanParty(name) {
    var s = String(name || "").replace(/\s+/g, " ").trim();
    if (!s || s === "—" || s === "-" || s === "无" || s === "未公布") return "";
    return s;
  }

  function hasAny(text, words) {
    if (!words) return false;
    for (var i = 0; i < words.length; i++) {
      if (words[i] && text.indexOf(words[i]) >= 0) return true;
    }
    return false;
  }

  function classify(item, rules) {
    rules = rules || {};
    var title = item.title || "";
    var lines = [];
    (rules["产品线"] || []).forEach(function (line) {
      if (line.id === "other") return;
      if (hasAny(title, line["关键词"])) lines.push(line.id);
    });
    if (!lines.length) lines.push("other");
    var typeText = title + " " + (item.type_hint || "");
    var ntype = "";
    (rules["公告类型"] || []).some(function (t) {
      if (hasAny(typeText, t["关键词"])) { ntype = t.id; return true; }
      return false;
    });
    if (!ntype) {
      (rules["公告类型"] || []).some(function (t) {
        if (t["名称"] === item.type_hint) { ntype = t.id; return true; }
        return false;
      });
    }
    if (!ntype) ntype = "tender";
    return { lines: lines, ntype: ntype };
  }

  function shortPlace(name) {
    return String(name || "")
      .replace(/维吾尔自治区|回族自治区|壮族自治区|自治区/g, "")
      .replace(/建设兵团/g, "兵团")
      .replace(/(省|市)$/g, "");
  }

  function canonicalProvince(item) {
    var raw = shortPlace(item.province || "");
    if (item.region === "henan" || raw.indexOf("河南") >= 0) return "河南";
    if (item.region === "guangzhou" || item.region === "guangdong" || raw.indexOf("广东") >= 0) return "广东";
    if (raw.indexOf("内蒙古") >= 0) return "内蒙古";
    if (raw.indexOf("广西") >= 0) return "广西";
    if (raw.indexOf("西藏") >= 0) return "西藏";
    if (raw.indexOf("宁夏") >= 0) return "宁夏";
    if (raw.indexOf("新疆") >= 0 && raw.indexOf("兵团") < 0) return "新疆";
    if (raw.indexOf("兵团") >= 0) return "兵团";
    return raw;
  }

  function regionLabel(item) {
    var prov = canonicalProvince(item);
    if (item.region === "guangzhou" || (prov === "广东" && (item.city || "").indexOf("广州") >= 0)) return "广东·广州";
    if (item.city) return prov + "·" + shortPlace(item.city);
    return prov || "";
  }

  function pickName(counts) {
    var best = "";
    var bestN = -1;
    Object.keys(counts).forEach(function (name) {
      var n = counts[name];
      if (
        n > bestN ||
        (n === bestN && name.length > best.length) ||
        (n === bestN && name.length === best.length && name.localeCompare(best, "zh") < 0)
      ) {
        best = name;
        bestN = n;
      }
    });
    return best;
  }

  function buildCompanies(items, rules) {
    var map = Object.create(null);
    (items || []).forEach(function (item) {
      var parties = [];
      var buyer = cleanParty(item.buyer);
      var winner = cleanParty(item.winner);
      var agency = agencyFromTitle(item.title || "");
      if (buyer) parties.push({ name: buyer, role: "采购人" });
      if (winner) parties.push({ name: winner, role: "中标人" });
      if (agency) parties.push({ name: agency, role: "代理机构" });
      var grouped = Object.create(null);
      parties.forEach(function (p) {
        var key = normName(p.name);
        if (!key || key.length < 2) return;
        if (!grouped[key]) grouped[key] = { names: Object.create(null), roles: [] };
        grouped[key].names[p.name] = (grouped[key].names[p.name] || 0) + 1;
        if (grouped[key].roles.indexOf(p.role) < 0) grouped[key].roles.push(p.role);
      });
      var info = classify(item, rules);
      var label = regionLabel(item);
      Object.keys(grouped).forEach(function (key) {
        var g = grouped[key];
        g.roles.sort(function (a, b) { return ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b); });
        var rec = map[key];
        if (!rec) {
          rec = map[key] = {
            key: key,
            nameCounts: Object.create(null),
            roles: Object.create(null),
            count: 0,
            latest: "",
            earliest: "",
            regions: Object.create(null),
            lines: Object.create(null),
            keywords: Object.create(null),
            notices: []
          };
        }
        Object.keys(g.names).forEach(function (n) {
          rec.nameCounts[n] = (rec.nameCounts[n] || 0) + g.names[n];
        });
        rec.count += 1;
        g.roles.forEach(function (role) {
          rec.roles[role] = (rec.roles[role] || 0) + 1;
        });
        var date = item.publish_date || "";
        if (date && (!rec.latest || date > rec.latest)) rec.latest = date;
        if (date && (!rec.earliest || date < rec.earliest)) rec.earliest = date;
        if (label) rec.regions[label] = (rec.regions[label] || 0) + 1;
        info.lines.forEach(function (id) {
          rec.lines[id] = (rec.lines[id] || 0) + 1;
        });
        (item.keywords || []).forEach(function (kw) {
          if (!kw) return;
          rec.keywords[kw] = (rec.keywords[kw] || 0) + 1;
        });
        rec.notices.push({
          id: item.id || "",
          roles: g.roles.slice(),
          date: date,
          title: item.title || "",
          url: item.url || "",
          region: label,
          budget: item.budget == null || item.budget === "" ? null : item.budget,
          ntype: info.ntype,
          lines: info.lines.slice(),
          keywords: (item.keywords || []).slice(),
          source: item.source || ""
        });
      });
    });

    var list = Object.keys(map).map(function (key) {
      var rec = map[key];
      rec.name = pickName(rec.nameCounts);
      rec.aliases = Object.keys(rec.nameCounts).filter(function (n) { return n !== rec.name; }).sort(function (a, b) {
        return rec.nameCounts[b] - rec.nameCounts[a] || a.localeCompare(b, "zh");
      });
      delete rec.nameCounts;
      rec.notices.sort(function (a, b) {
        if (!a.date && !b.date) return (a.title || "").localeCompare(b.title || "", "zh");
        if (!a.date) return 1;
        if (!b.date) return -1;
        if (a.date > b.date) return -1;
        if (a.date < b.date) return 1;
        return (a.title || "").localeCompare(b.title || "", "zh");
      });
      return rec;
    });
    list.sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      if (a.latest !== b.latest) return a.latest < b.latest ? 1 : -1;
      return a.name.localeCompare(b.name, "zh");
    });
    return list;
  }

  function queryGroups(q) {
    var raw = String(q || "").trim();
    if (!raw) return [];
    return raw.split(/[|,，]/).map(function (part) {
      return part.trim().split(/\s+/).filter(Boolean);
    }).filter(function (group) { return group.length; });
  }

  function matchName(companyOrName, groups) {
    if (!groups || !groups.length) return true;
    var blob;
    if (companyOrName && typeof companyOrName === "object") {
      blob = [companyOrName.name].concat(companyOrName.aliases || []).map(normName).join("\n");
    } else {
      blob = normName(companyOrName);
    }
    return groups.some(function (terms) {
      return terms.every(function (term) {
        var needle = normName(term);
        return !!needle && blob.indexOf(needle) >= 0;
      });
    });
  }

  function moneyText(n) {
    if (n == null || n === "") return "—";
    var num = Number(n);
    if (!isFinite(num)) return "—";
    if (Math.abs(num) >= 10000) {
      var w = num / 10000;
      var s = w >= 100 ? String(Math.round(w)) : w.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
      return s + "万";
    }
    return Math.round(num).toLocaleString("zh-CN") + "元";
  }

  return {
    ROLE_ORDER: ROLE_ORDER,
    normName: normName,
    agencyFromTitle: agencyFromTitle,
    buildCompanies: buildCompanies,
    queryGroups: queryGroups,
    matchName: matchName,
    moneyText: moneyText,
    regionLabel: regionLabel,
    classify: classify
  };
});

function boot(api) {
  "use strict";
  var EXAMPLES = ["河南锐思博尔科技有限公司", "深圳市", "深圳市共时科技有限公司"];
  var FIELDS = [
    ["credit_code", "统一社会信用代码"],
    ["legal_person", "法定代表人"],
    ["reg_capital", "注册资本"],
    ["status", "登记状态"],
    ["ent_type", "企业类型"],
    ["established", "成立日期"],
    ["approved", "核准日期"],
    ["reg_authority", "登记机关"],
    ["address", "住所"],
    ["region", "所属地区"]
  ];

  var rules = null;
  var companies = [];
  var byKey = Object.create(null);
  var meta = {};
  var tendersReady = false;
  var state = { q: "", pick: "" };
  var cache = null;
  var seq = 0;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function shown(value) {
    var text = String(value == null ? "" : value).trim();
    return text ? esc(text) : "暂无";
  }

  function readUrl() {
    var params = new URLSearchParams(location.search);
    state.q = params.get("q") || params.get("name") || "";
    state.pick = params.get("pick") || "";
  }

  function href(patch) {
    var next = { q: state.q, pick: state.pick };
    Object.keys(patch || {}).forEach(function (key) { next[key] = patch[key]; });
    var params = new URLSearchParams();
    if (next.q) params.set("q", next.q);
    if (next.pick) params.set("pick", next.pick);
    var qs = params.toString();
    return "companies.html" + (qs ? "?" + qs : "");
  }

  function statusClass(status) {
    var text = status || "";
    if (/存续|在营|在业|开业|正常/.test(text)) return "live";
    if (/吊销|注销|撤销|清算/.test(text)) return "dead";
    return "quiet";
  }

  function tagsHtml(company) {
    var html = "";
    if (company.status) html += '<span class="tag ' + statusClass(company.status) + '">' + esc(company.status) + "</span>";
    (company.tags || []).forEach(function (tag) {
      html += '<span class="tag">' + esc(tag) + "</span>";
    });
    return html;
  }

  function tenderOf(name) {
    if (!tendersReady || !name) return null;
    return byKey[api.normName(name)] || null;
  }

  function tenderSection(name) {
    var record = tenderOf(name);
    if (!record || !record.count) return "";
    var rows = record.notices.slice(0, 8).map(function (notice) {
      var title = notice.url
        ? '<a href="' + esc(notice.url) + '" target="_blank" rel="noopener">' + esc(notice.title) + "</a>"
        : esc(notice.title);
      var locate = notice.id
        ? '<a href="index.html?id=' + esc(encodeURIComponent(notice.id)) + '">在列表中定位</a>'
        : "";
      return "<tr><td>" + esc(notice.date || "—") + "</td><td>" + esc((notice.roles || []).join("、")) +
        "</td><td class=\"title\">" + title + '<div class="sub">' + locate + "</div></td><td class=\"co-hide-sm\">" +
        esc(notice.region || "—") + "</td></tr>";
    }).join("");
    var more = record.count > 8
      ? '<p class="co-fine">还有 ' + (record.count - 8) + ' 条。<a href="index.html?q=' + esc(encodeURIComponent(name)) + '">在标讯里继续看</a></p>'
      : "";
    return "<h3>本雷达关联标讯</h3><p class=\"co-fine\">只列出招标雷达已经收录、且名称对得上的公告。</p>" +
      '<div class="table-wrap"><table><thead><tr><th>发布</th><th>角色</th><th>标题</th><th class="co-hide-sm">地区</th></tr></thead><tbody>' +
      rows + "</tbody></table></div>" + more;
  }

  function placeholders() {
    return '<h3>尚未开通</h3><div class="co-placeholders">' +
      ["招投标动态", "企业图谱", "股权结构", "关系图谱"].map(function (label) {
        return '<button type="button" disabled>' + label + "</button>";
      }).join("") +
      '</div><p class="co-fine">公示系统这次没有这些栏目。入口先留着，点不了。</p>';
  }

  function fieldGrid(company) {
    var cells = FIELDS.map(function (pair) {
      return "<div><dt>" + pair[1] + "</dt><dd>" + shown(company[pair[0]]) + "</dd></div>";
    }).join("");
    return '<dl class="co-fields">' + cells +
      '<div class="wide"><dt>经营范围</dt><dd>' + shown(company.scope) + "</dd></div></dl>";
  }

  function peopleTable(title, rows, second) {
    var body = rows && rows.length
      ? rows.map(function (row) {
        return "<tr><td>" + shown(row.name) + "</td><td>" + shown(row[second]) + "</td></tr>";
      }).join("")
      : '<tr><td colspan="2">暂无</td></tr>';
    var head = second === "ratio" ? "<th>姓名 / 名称</th><th>持股比例</th>" : "<th>姓名</th><th>职务</th>";
    return "<h3>" + title + "</h3><div class=\"table-wrap\"><table><thead><tr>" + head +
      "</tr></thead><tbody>" + body + "</tbody></table></div>";
  }

  function cardHtml(company) {
    var pick = company.credit_code || company.name;
    var radar = tenderOf(company.name);
    var extra = radar && radar.count ? '<p class="reg-radar">本雷达里有 ' + radar.count + " 条相关公告</p>" : "";
    return '<a class="reg-card js" href="' + esc(href({ pick: pick })) + '">' +
      '<div class="reg-card-top"><strong class="reg-name">' + esc(company.name || "未命名主体") + "</strong>" +
      '<span class="reg-tags">' + tagsHtml(company) + "</span></div>" +
      '<dl class="reg-meta">' +
      "<div><dt>法定代表人</dt><dd>" + shown(company.legal_person) + "</dd></div>" +
      "<div><dt>注册资本</dt><dd>" + shown(company.reg_capital) + "</dd></div>" +
      "<div><dt>成立日期</dt><dd>" + shown(company.established) + "</dd></div>" +
      "</dl>" + extra + "</a>";
  }

  function officialLink(url) {
    var href = url || "https://www.gsxt.gov.cn/index.html";
    return '<a href="' + esc(href) + '" target="_blank" rel="noopener">打开国家企业信用信息公示系统</a>';
  }

  function renderIntro() {
    $("view").innerHTML = '<p class="co-empty">输入企业名称或统一社会信用代码。可以查任意市场主体，不限本雷达已经收录的单位。</p>';
    document.title = "查公司 · 共时招标雷达";
  }

  function renderPayload(payload) {
    if (!payload) {
      renderIntro();
      return;
    }
    if (!payload.ok) {
      $("view").innerHTML = '<div class="co-error"><p>' + esc(payload.message || "公示系统限流，请稍后重试。") + "</p><p>" +
        officialLink(payload.source_home) + "</p></div>";
      document.title = "查公司 · 共时招标雷达";
      return;
    }
    var results = payload.results || [];
    if (state.pick) {
      var picked = null;
      results.forEach(function (company) {
        var key = company.credit_code || company.name;
        if (key === state.pick) picked = company;
      });
      if (picked) {
        renderDetail(picked, payload);
        return;
      }
    }
    var summary = "公示系统返回 " + results.length + " 家。点开看工商信息。";
    $("view").innerHTML = '<p class="co-sum">' + esc(summary) + " 来源：" + esc(payload.source || "") +
      (payload.queried_at ? " · " + esc(payload.queried_at) : "") + "</p>" +
      results.map(cardHtml).join("");
    document.title = "查公司 · 共时招标雷达";
  }

  function renderDetail(company, payload) {
    $("view").innerHTML =
      '<p><a class="co-back js" href="' + esc(href({ pick: "" })) + '">← 返回结果</a></p>' +
      '<h2 class="co-title">' + esc(company.name || "未命名主体") + "</h2>" +
      '<p class="reg-tags">' + tagsHtml(company) + "</p>" +
      '<p class="co-fine">来源：' + esc(company.source_name || payload.source || "") +
      (payload.queried_at ? " · 查询于 " + esc(payload.queried_at) : "") + " · " +
      officialLink(company.source_url || payload.source_home) + "</p>" +
      '<p class="co-disclaimer">没有抓到的字段显示「暂无」。这里不补写登记信息。</p>' +
      "<h3>工商信息</h3>" + fieldGrid(company) +
      peopleTable("股东信息", company.shareholders, "ratio") +
      peopleTable("主要人员", company.personnel, "title") +
      placeholders() +
      tenderSection(company.name);
    document.title = (company.name || "查公司") + " · 查公司";
  }

  function render() {
    var box = $("q");
    if (box && document.activeElement !== box) box.value = state.q;
    var buttons = document.querySelectorAll("#examples button");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].className = buttons[i].getAttribute("data-ex") === state.q ? "on" : "";
    }
    if (!state.q) {
      cache = null;
      renderIntro();
      return;
    }
    if (cache && cache.query === state.q) renderPayload(cache);
    else $("view").innerHTML = '<p class="co-loading">正在查询国家企业信用信息公示系统…</p>';
  }

  function search(q, push, keepPick) {
    state.q = String(q || "").trim();
    if (!keepPick) state.pick = "";
    var url = href();
    if (push) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    render();
    if (!state.q) return;
    var ticket = ++seq;
    var endpoint = new URL("api/company", location.href);
    endpoint.searchParams.set("q", state.q);
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 40000);
    fetch(endpoint.href, { headers: { "Accept": "application/json" }, signal: controller.signal })
      .then(function (response) { return response.text(); })
      .then(function (text) {
        if (ticket !== seq) return;
        var payload;
        try { payload = JSON.parse(text); }
        catch (err) {
          payload = {
            ok: false,
            code: "static",
            query: state.q,
            message: "当前打开的是静态页面，连不上查询服务。请在仓库目录运行 python3 scripts/serve.py，再用 http://127.0.0.1:4173/companies.html 查询。"
          };
        }
        cache = payload;
        render();
      })
      .catch(function () {
        if (ticket !== seq) return;
        cache = {
          ok: false,
          code: "timeout",
          query: state.q,
          message: "公示系统没有在时限内响应，请稍后重试。"
        };
        render();
      })
      .then(function () { clearTimeout(timer); });
  }

  function bind() {
    $("examples").innerHTML = EXAMPLES.map(function (word) {
      return '<button type="button" data-ex="' + esc(word) + '">' + esc(word) + "</button>";
    }).join("");
    $("examples").onclick = function (event) {
      var button = event.target.closest ? event.target.closest("button") : null;
      if (!button) return;
      var word = button.getAttribute("data-ex") || "";
      $("q").value = word;
      search(word, true);
    };
    $("go").onclick = function () { search($("q").value, true); };
    $("q").addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      event.preventDefault();
      search(this.value, true);
    });
    $("view").addEventListener("click", function (event) {
      var link = event.target.closest ? event.target.closest("a.js") : null;
      if (!link) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      var target = link.getAttribute("href") || "";
      if (target.indexOf("companies.html") !== 0) return;
      event.preventDefault();
      history.pushState(null, "", target);
      readUrl();
      render();
      window.scrollTo(0, 0);
    });
    window.addEventListener("popstate", function () {
      readUrl();
      if (cache && cache.query === state.q) render();
      else search(state.q, false, true);
    });
  }

  readUrl();
  bind();
  if (state.q) search(state.q, false, true);
  else render();
  Promise.all([
    fetch("data/tenders.json", { cache: "no-cache" }).then(function (response) { if (!response.ok) throw new Error("数据文件"); return response.json(); }),
    fetch("config/rules.json", { cache: "no-cache" }).then(function (response) { if (!response.ok) throw new Error("规则文件"); return response.json(); })
  ]).then(function (pair) {
    meta = pair[0] || {};
    rules = pair[1] || {};
    companies = api.buildCompanies(meta.items || [], rules);
    companies.forEach(function (company) { byKey[company.key] = company; });
    tendersReady = true;
    var updated = $("updated");
    if (updated) updated.textContent = meta.updated_at ? "数据更新于 " + meta.updated_at + "（北京时间）" : "暂无更新时间";
    if (cache && cache.ok) render();
  }).catch(function () {
    var updated = $("updated");
    if (updated && !tendersReady) updated.textContent = "标讯文件没读到，工商查询仍可使用。";
  });
}
