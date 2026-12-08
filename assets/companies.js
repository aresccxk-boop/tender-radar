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
  var PAGE = 30;
  var TPAGE = 20;
  var EXAMPLES = ["大学", "教育局", "招标代理", "郑州", "中学"];
  var ROLE_ORDER = api.ROLE_ORDER;

  var rules = null;
  var companies = [];
  var byKey = Object.create(null);
  var meta = {};
  var ready = false;
  var failed = false;
  var state = blankState();

  function blankState() {
    return { q: "", role: "", sort: "count", dir: "desc", page: 1, name: "", tpage: 1 };
  }

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function nameOf(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]["名称"] || list[i].name || id;
    return id;
  }

  function readUrl() {
    var p = new URLSearchParams(location.search);
    state = blankState();
    state.q = p.get("q") || "";
    var role = p.get("role") || "";
    state.role = ROLE_ORDER.indexOf(role) >= 0 ? role : "";
    var sort = p.get("sort") || "count";
    state.sort = sort === "latest" || sort === "name" ? sort : "count";
    state.dir = p.get("dir") === "asc" ? "asc" : "desc";
    state.page = Math.max(1, parseInt(p.get("page") || "1", 10) || 1);
    state.name = p.get("name") || "";
    state.tpage = Math.max(1, parseInt(p.get("tpage") || "1", 10) || 1);
  }

  function href(patch) {
    var next = {
      q: state.q, role: state.role, sort: state.sort, dir: state.dir,
      page: state.page, name: state.name, tpage: state.tpage
    };
    Object.keys(patch || {}).forEach(function (k) { next[k] = patch[k]; });
    var p = new URLSearchParams();
    if (next.q) p.set("q", next.q);
    if (next.role) p.set("role", next.role);
    if (next.sort && next.sort !== "count") p.set("sort", next.sort);
    if (next.dir && next.dir !== "desc") p.set("dir", next.dir);
    if (next.page > 1) p.set("page", String(next.page));
    if (next.name) p.set("name", next.name);
    if (next.name && next.tpage > 1) p.set("tpage", String(next.tpage));
    var qs = p.toString();
    return "companies.html" + (qs ? "?" + qs : "");
  }

  function writeUrl(mode) {
    var url = href();
    if (mode === "push") history.pushState(null, "", url);
    else history.replaceState(null, "", url);
  }

  function pairs(obj) {
    return Object.keys(obj || {}).map(function (k) { return { name: k, n: obj[k] }; }).sort(function (a, b) {
      return b.n - a.n || a.name.localeCompare(b.name, "zh");
    });
  }

  function roleTags(roles, withCount) {
    var list = Array.isArray(roles) ? roles : ROLE_ORDER.filter(function (r) { return roles && roles[r]; });
    return list.map(function (role) {
      var cls = role === "中标人" ? " win" : role === "代理机构" ? " agent" : "";
      var extra = !Array.isArray(roles) && withCount ? " " + roles[role] : "";
      return '<span class="tag' + cls + '">' + esc(role + extra) + "</span>";
    }).join("");
  }

  function findCompany(name) {
    var key = api.normName(name);
    return key ? byKey[key] || null : null;
  }

  function sortList(list) {
    var dir = state.dir === "asc" ? 1 : -1;
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      if (key === "name") return a.name.localeCompare(b.name, "zh") * dir;
      var av = key === "latest" ? a.latest : a.count;
      var bv = key === "latest" ? b.latest : b.count;
      var aEmpty = av == null || av === "";
      var bEmpty = bv == null || bv === "";
      if (aEmpty && bEmpty) return a.name.localeCompare(b.name, "zh");
      if (aEmpty) return 1;
      if (bEmpty) return -1;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      if (key !== "latest" && a.latest !== b.latest) return a.latest < b.latest ? 1 : -1;
      return a.name.localeCompare(b.name, "zh");
    });
  }

  function highlight(text, groups) {
    var src = String(text == null ? "" : text);
    if (!src) return "";
    var terms = [];
    (groups || []).forEach(function (group) {
      group.forEach(function (term) {
        if (term && terms.indexOf(term) < 0) terms.push(term);
      });
    });
    if (!terms.length) return esc(src);
    terms.sort(function (a, b) { return b.length - a.length; });
    var parts = src.split(new RegExp("(" + terms.map(function (t) {
      return String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("|") + ")", "ig"));
    return parts.map(function (part, i) {
      return i % 2 === 1 ? "<mark>" + esc(part) + "</mark>" : esc(part);
    }).join("");
  }

  function budgetSummary(notices) {
    var sum = 0;
    var known = 0;
    notices.forEach(function (n) {
      if (n.budget != null && n.budget !== "") { sum += Number(n.budget); known++; }
    });
    if (!known) return "这些标讯没有写明预算。";
    return "写明预算的有 " + known + " 条，合计 " + api.moneyText(sum) + "。";
  }

  function renderList() {
    var groups = api.queryGroups(state.q);
    var named = companies.filter(function (co) { return api.matchName(co, groups); });
    var roleCounts = { "采购人": 0, "中标人": 0, "代理机构": 0 };
    named.forEach(function (co) {
      ROLE_ORDER.forEach(function (role) { if (co.roles[role]) roleCounts[role] += 1; });
    });
    var shown = named.filter(function (co) { return !state.role || co.roles[state.role]; });
    shown = sortList(shown);
    var pages = Math.max(1, Math.ceil(shown.length / PAGE) || 1);
    if (state.page > pages) {
      state.page = pages;
      writeUrl("replace");
    }
    var start = (state.page - 1) * PAGE;
    var slice = shown.slice(start, start + PAGE);
    var summary;
    if (!shown.length) summary = "没有符合条件的单位。换个名称，或去掉角色筛选。";
    else if (!state.q && !state.role) summary = "库内 " + companies.length + " 家单位。未输入名称时按出现次数排列。";
    else summary = "找到 " + shown.length + " 家" + (state.q ? "（" + state.q + "）" : "") + "。";

    var chips = '<a class="js' + (state.role ? "" : " on") + '" href="' + esc(href({ role: "", page: 1 })) + '">全部 ' + named.length + "</a>" +
      ROLE_ORDER.map(function (role) {
        var next = state.role === role ? "" : role;
        return '<a class="js' + (state.role === role ? " on" : "") + '" href="' + esc(href({ role: next, page: 1 })) + '">' + esc(role) + " " + roleCounts[role] + "</a>";
      }).join("");

    var sorts = [
      ["count", "出现次数"],
      ["latest", "最近出现"],
      ["name", "名称"]
    ].map(function (pair) {
      var key = pair[0];
      var dir = state.sort === key ? (state.dir === "desc" ? "asc" : "desc") : (key === "name" ? "asc" : "desc");
      var arrow = state.sort === key ? (state.dir === "asc" ? " ↑" : " ↓") : "";
      return '<a class="js' + (state.sort === key ? " on" : "") + '" href="' + esc(href({ sort: key, dir: dir, page: 1 })) + '">' + pair[1] + arrow + "</a>";
    }).join("");

    var rows;
    if (!slice.length) rows = '<p class="co-empty">没有符合条件的单位。</p>';
    else rows = slice.map(function (co) {
      return '<a class="co-row js" href="' + esc(href({ name: co.name, tpage: 1 })) + '">' +
        '<span class="co-name">' + highlight(co.name, groups) + "</span>" +
        '<span class="co-count">' + co.count + " 次</span>" +
        '<span class="co-roles">' + roleTags(co.roles, false) + "</span>" +
        '<span class="co-date">最近 ' + esc(co.latest || "—") + "</span>" +
        "</a>";
    }).join("");

    var pager = '<div class="co-pager">' +
      (state.page > 1 ? '<a class="js" href="' + esc(href({ page: state.page - 1 })) + '">上一页</a>' : '<span class="off">上一页</span>') +
      "<span>" + state.page + " / " + pages + "</span>" +
      (state.page < pages ? '<a class="js" href="' + esc(href({ page: state.page + 1 })) + '">下一页</a>' : '<span class="off">下一页</span>') +
      "</div>";

    $("view").innerHTML =
      '<div class="chips">' + chips + "</div>" +
      '<div class="co-tools"><p class="co-sum">' + esc(summary) + '</p><div class="sorts">' + sorts + "</div></div>" +
      rows +
      (shown.length ? pager : "");
    document.title = "查公司 · 共时招标雷达";
  }

  function renderDetail() {
    var co = findCompany(state.name);
    if (!co) {
      $("view").innerHTML =
        '<p><a class="co-back js" href="' + esc(href({ name: "", tpage: 1 })) + '">← 返回单位列表</a></p>' +
        '<p class="co-empty">库内没有「' + esc(state.name) + '」。名称要和标讯里的采购单位、中标单位或标题中的代理机构一致。</p>' +
        '<p><a class="js co-back" href="' + esc(href({ q: state.name, name: "", page: 1, tpage: 1 })) + '">用这个词搜索</a></p>';
      document.title = "查公司 · 共时招标雷达";
      return;
    }
    var pages = Math.max(1, Math.ceil(co.notices.length / TPAGE) || 1);
    if (state.tpage > pages) {
      state.tpage = pages;
      writeUrl("replace");
    }
    var start = (state.tpage - 1) * TPAGE;
    var slice = co.notices.slice(start, start + TPAGE);
    var regs = pairs(co.regions);
    var topRegs = regs.slice(0, 8);
    var restRegs = regs.slice(8);
    var maxReg = topRegs.length ? topRegs[0].n : 1;
    var regHtml = topRegs.length ? topRegs.map(function (r) {
      var width = Math.max(2, Math.round(r.n / maxReg * 100));
      return '<div class="bar"><span class="bar-k">' + esc(r.name) + '</span><span class="bar-t"><i style="width:' + width + '%"></i></span><span class="bar-n">' + r.n + "</span></div>";
    }).join("") : '<p class="co-fine">这些标讯没有写明地区。</p>';
    if (restRegs.length) {
      var restN = 0;
      restRegs.forEach(function (r) { restN += r.n; });
      regHtml += '<p class="co-fine">其余 ' + restRegs.length + " 个地区，" + restN + " 条。</p>";
    }
    var linePairs = pairs(co.lines);
    var lineHtml = linePairs.map(function (r) {
      return '<span class="tag">' + esc(nameOf(rules["产品线"] || [], r.name)) + " " + r.n + "</span>";
    }).join("");
    var kwPairs = pairs(co.keywords).slice(0, 8);
    var kwHtml = kwPairs.length
      ? '<p class="kw">' + kwPairs.map(function (r) { return '<span class="tag">' + esc(r.name) + " " + r.n + "</span>"; }).join("") + "</p>"
      : '<p class="co-fine">这些标讯没有单独记下关键词。</p>';
    var alias = co.aliases && co.aliases.length
      ? '<p class="co-alias">标讯里也写成：' + esc(co.aliases.slice(0, 3).join("、")) + "</p>"
      : "";
    var rows = slice.map(function (n) {
      var title = n.url
        ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.title) + "</a>"
        : esc(n.title);
      var loc = n.id ? '<a class="co-loc" href="index.html?id=' + esc(encodeURIComponent(n.id)) + '">在列表中定位</a>' : "";
      var source = n.source ? '<span>' + esc(n.source) + "</span>" : "";
      return "<tr>" +
        '<td class="date">' + esc(n.date || "—") + "</td>" +
        "<td>" + roleTags(n.roles, false) + "</td>" +
        '<td class="title">' + title + '<div class="sub">' + loc + source + "</div></td>" +
        '<td class="co-hide-sm">' + esc(n.region || "—") + "</td>" +
        '<td class="co-hide-sm">' + esc(nameOf(rules["公告类型"] || [], n.ntype)) + "</td>" +
        '<td class="num co-hide-sm">' + esc(api.moneyText(n.budget)) + "</td>" +
        "</tr>";
    }).join("");
    var pager = "";
    if (co.notices.length > TPAGE) {
      pager = '<div class="co-pager">' +
        (state.tpage > 1 ? '<a class="js" href="' + esc(href({ tpage: state.tpage - 1 })) + '">上一页</a>' : '<span class="off">上一页</span>') +
        "<span>" + state.tpage + " / " + pages + "</span>" +
        (state.tpage < pages ? '<a class="js" href="' + esc(href({ tpage: state.tpage + 1 })) + '">下一页</a>' : '<span class="off">下一页</span>') +
        "</div>";
    }
    $("view").innerHTML =
      '<p><a class="co-back js" href="' + esc(href({ name: "", tpage: 1 })) + '">← 返回单位列表</a></p>' +
      '<h2 class="co-title">' + esc(co.name) + "</h2>" +
      alias +
      "<p>" + roleTags(co.roles, true) + "</p>" +
      '<p class="co-disclaimer">工商司法数据需商业接口，当前为标讯关联档案。</p>' +
      '<p class="co-fine">采购人和中标人来自标讯字段，代理机构从公告标题识别。</p>' +
      '<div class="co-stats">' +
        '<div class="co-stat"><strong>' + co.count + "</strong><span>次出现</span></div>" +
        '<div class="co-stat"><strong>' + esc(co.latest || "—") + "</strong><span>最近出现</span></div>" +
        '<div class="co-stat"><strong>' + esc(co.earliest || "—") + "</strong><span>最早出现</span></div>" +
        '<div class="co-stat"><strong>' + regs.length + "</strong><span>个地区</span></div>" +
      "</div>" +
      '<p class="co-fine">' + esc(budgetSummary(co.notices)) + "</p>" +
      '<div class="co-split">' +
        '<section class="co-card"><h3>地区分布</h3>' + regHtml + "</section>" +
        '<section class="co-card"><h3>产品线与关键词</h3><p class="kw">' + lineHtml + "</p>" + kwHtml + "</section>" +
      "</div>" +
      "<h3>关联标讯</h3>" +
      '<div class="table-wrap co-time"><table><thead><tr>' +
        "<th>发布</th><th>角色</th><th>标题</th><th class=\"co-hide-sm\">地区</th><th class=\"co-hide-sm\">类型</th><th class=\"co-hide-sm\">预算</th>" +
        "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
      pager;
    document.title = co.name + " · 查公司";
  }

  function syncExamples() {
    var buttons = document.querySelectorAll("#examples button");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].className = buttons[i].getAttribute("data-ex") === state.q.trim() ? "on" : "";
    }
  }

  function render() {
    if (failed) return;
    if (!ready) {
      $("view").innerHTML = '<p class="co-loading">正在读取标讯…</p>';
      return;
    }
    var box = $("q");
    if (box && document.activeElement !== box) box.value = state.q;
    if (state.name) renderDetail();
    else renderList();
    syncExamples();
    var updated = $("updated");
    if (updated && meta.updated_at) updated.textContent = "数据更新于 " + meta.updated_at + "（北京时间）";
  }

  function bind() {
    $("examples").innerHTML = EXAMPLES.map(function (word) {
      return '<button type="button" data-ex="' + esc(word) + '">' + esc(word) + "</button>";
    }).join("");
    $("examples").onclick = function (e) {
      var btn = e.target.closest ? e.target.closest("button") : null;
      if (!btn) return;
      var word = btn.getAttribute("data-ex") || "";
      state.q = state.q.trim() === word ? "" : word;
      state.name = "";
      state.page = 1;
      state.tpage = 1;
      $("q").value = state.q;
      writeUrl("push");
      render();
    };
    var qTimer;
    $("q").addEventListener("input", function () {
      var value = this.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () {
        if (state.name) return;
        state.q = value;
        state.page = 1;
        writeUrl("replace");
        render();
      }, 200);
    });
    $("q").addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      state.q = this.value;
      state.name = "";
      state.page = 1;
      state.tpage = 1;
      writeUrl("push");
      render();
    });
    $("go").onclick = function () {
      state.q = $("q").value;
      state.name = "";
      state.page = 1;
      state.tpage = 1;
      writeUrl("push");
      render();
    };
    $("view").addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a.js") : null;
      if (!a) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      var link = a.getAttribute("href") || "";
      if (link.indexOf("companies.html") !== 0) return;
      e.preventDefault();
      var prev = state.name + "|" + state.page + "|" + state.tpage;
      history.pushState(null, "", link);
      readUrl();
      render();
      if ((state.name + "|" + state.page + "|" + state.tpage) !== prev) window.scrollTo(0, 0);
    });
    window.addEventListener("popstate", function () {
      readUrl();
      render();
    });
  }

  readUrl();
  bind();
  Promise.all([
    fetch("data/tenders.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("数据文件"); return r.json(); }),
    fetch("config/rules.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("规则文件"); return r.json(); })
  ]).then(function (pair) {
    meta = pair[0] || {};
    rules = pair[1] || {};
    companies = api.buildCompanies(meta.items || [], rules);
    byKey = Object.create(null);
    companies.forEach(function (co) { byKey[co.key] = co; });
    ready = true;
    render();
  }).catch(function (err) {
    failed = true;
    $("updated").textContent = "数据读取失败：" + (err && err.message ? err.message : "未知错误");
    $("view").innerHTML = '<p class="co-empty">没有读到 data/tenders.json 或 config/rules.json。请用本地网页服务打开，不要直接双击文件。</p>';
  });
}
