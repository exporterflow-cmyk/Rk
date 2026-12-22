// Loads dashboard-published content into the Events by Yash static site.
// If anything fails, the original hardcoded page stays exactly as it was.
(function () {
  "use strict";
  var DEFAULT_URL = "https://raw.githubusercontent.com/exporterflow-cmyk/Rk/main/eventsbyyash/content.json";
  var params = new URLSearchParams(location.search);
  var url = params.get("content") || DEFAULT_URL;
  fetch(url + (url.indexOf("?") === -1 ? "?" : "&") + "v=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(apply)
    .catch(function () { /* keep original page */ });

  function txt(sel, value) {
    if (!value) return;
    var el = document.querySelector(sel);
    if (el) el.textContent = value;
  }
  function apply(c) {
    if (!c || typeof c !== "object") return;

    if (c.announcement) {
      var bar = document.createElement("div");
      bar.textContent = c.announcement;
      bar.style.cssText = "background:#e8c96a;color:#14120c;text-align:center;" +
        "font:600 14px system-ui,sans-serif;padding:9px 14px;position:relative;z-index:60";
      document.body.insertBefore(bar, document.body.firstChild);
    }

    var h1 = document.querySelector(".hero h1");
    if (h1 && (c.heading || c.headingAccent)) {
      h1.textContent = "";
      h1.appendChild(document.createTextNode(c.heading || ""));
      if (c.headingAccent) {
        h1.appendChild(document.createElement("br"));
        var em = document.createElement("em");
        em.textContent = c.headingAccent;
        h1.appendChild(em);
      }
    }
    txt(".hero .sub", c.heroText);

    var digits = String(c.phone || "").replace(/\D/g, "");
    if (digits) {
      document.querySelectorAll('a[href^="tel:"]').forEach(function (a) {
        a.href = "tel:+" + digits;
        if (/\d{5}/.test(a.textContent)) a.textContent = c.phone;
      });
      document.querySelectorAll('a[href*="wa.me/"]').forEach(function (a) {
        a.href = a.href.replace(/wa\.me\/\d+/, "wa.me/" + digits);
      });
      // Occasion/planner buttons rebuild WhatsApp links with the old number;
      // rewrite at click time so they always use the published number.
      document.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest('a[href*="wa.me/"],a[href^="tel:"]');
        if (!a) return;
        if (a.href.indexOf("wa.me/") !== -1) a.href = a.href.replace(/wa\.me\/\d+/, "wa.me/" + digits);
        if (a.getAttribute("href").indexOf("tel:") === 0) a.href = "tel:+" + digits;
      }, true);
      var foot = document.querySelector("footer small");
      if (foot) foot.innerHTML = foot.innerHTML.replace(/\+91[\d ]{10,}/, c.phone);
    }

    if (c.instagram) {
      document.querySelectorAll('a[href*="instagram.com/"]').forEach(function (a) {
        a.href = "https://www.instagram.com/" + c.instagram;
        if (a.textContent.indexOf("@") !== -1) a.textContent = "@" + c.instagram;
      });
    }

    var rows = document.querySelectorAll(".visit-card .vrow");
    rows.forEach(function (row) {
      var label = row.querySelector("b");
      if (!label) return;
      var box = label.parentElement;
      if (label.textContent === "Address" && c.address) {
        box.childNodes.forEach(function (n) { if (n.nodeType === 3) n.textContent = c.address; });
      }
      if (label.textContent === "Hours" && c.hours) {
        box.childNodes.forEach(function (n) { if (n.nodeType === 3) n.textContent = c.hours; });
      }
    });
    if (c.hours) {
      document.querySelectorAll(".pill").forEach(function (p) {
        if (/Open daily/.test(p.textContent)) p.textContent = c.hours.replace("Open every day,", "Open daily ·");
      });
    }

    if (Array.isArray(c.services) && c.services.length) {
      var list = document.getElementById("svcList");
      if (list) {
        list.innerHTML = "";
        c.services.forEach(function (s, idx) {
          var d = document.createElement("div");
          d.className = "svc";
          var btn = document.createElement("button");
          btn.setAttribute("aria-expanded", "false");
          btn.innerHTML = '<span class="num"></span><span class="name"></span><span class="plus">+</span>';
          btn.querySelector(".num").textContent = "0" + (idx + 1);
          btn.querySelector(".name").textContent = s.name || "";
          var panel = document.createElement("div");
          panel.className = "panel";
          var p = document.createElement("p");
          p.textContent = s.desc || "";
          panel.appendChild(p);
          btn.addEventListener("click", function () {
            var open = d.classList.contains("open");
            list.querySelectorAll(".svc").forEach(function (x) {
              x.classList.remove("open");
              x.querySelector(".panel").style.maxHeight = "0";
              x.querySelector("button").setAttribute("aria-expanded", "false");
            });
            if (!open) {
              d.classList.add("open");
              panel.style.maxHeight = panel.scrollHeight + "px";
              btn.setAttribute("aria-expanded", "true");
            }
          });
          d.appendChild(btn); d.appendChild(panel); list.appendChild(d);
        });
      }
    }

    if (Array.isArray(c.gallery)) {
      var items = document.querySelectorAll(".g-item");
      c.gallery.forEach(function (g, i) {
        if (!items[i]) return;
        if (g.caption) {
          var cap = items[i].querySelector("figcaption");
          if (cap) cap.textContent = g.caption;
        }
        if (g.url && /^https:\/\/raw\.githubusercontent\.com\//.test(g.url)) {
          var img = items[i].querySelector("img");
          if (img) { img.src = g.url; img.alt = g.caption || img.alt; }
        }
      });
    }

    if (Array.isArray(c.heroPhotos)) {
      var heroImgs = document.querySelectorAll("#heroFrame img");
      var thumbs = document.querySelectorAll("#heroThumbs button img");
      c.heroPhotos.forEach(function (g, i) {
        if (!heroImgs[i]) return;
        if (g.caption) heroImgs[i].dataset.cap = g.caption;
        if (g.url && /^https:\/\/raw\.githubusercontent\.com\//.test(g.url)) {
          heroImgs[i].src = g.url;
          if (thumbs[i]) thumbs[i].src = g.url;
        }
      });
      var capEl = document.getElementById("heroCap");
      if (capEl && heroImgs[0]) capEl.textContent = heroImgs[0].dataset.cap;
    }
    if (c.seoTitle) document.title = c.seoTitle;
    if (c.seoDescription) {
      var meta = document.querySelector('meta[name="description"]');
      if (!meta) { meta = document.createElement("meta"); meta.setAttribute("name", "description"); document.head.appendChild(meta); }
      meta.setAttribute("content", c.seoDescription);
    }

    function extraSection(id, eyebrow, title) {
      var sec = document.createElement("section");
      sec.id = id;
      sec.style.cssText = "background:#f4f2ee;padding:72px 20px";
      var wrap = document.createElement("div");
      wrap.style.cssText = "max-width:880px;margin:0 auto";
      var head = document.createElement("div");
      head.style.cssText = "text-align:center;margin-bottom:36px";
      var eb = document.createElement("p"); eb.textContent = eyebrow;
      eb.style.cssText = "color:#b08d4f;letter-spacing:.18em;text-transform:uppercase;font-size:.78rem;margin:0 0 8px";
      var h = document.createElement("h2"); h.textContent = title;
      h.style.cssText = "font-family:'Cormorant Garamond',Georgia,serif;font-weight:500;font-size:clamp(1.9rem,4.5vw,2.7rem);margin:0;color:#151515";
      head.appendChild(eb); head.appendChild(h); wrap.appendChild(head); sec.appendChild(wrap);
      var anchor = document.getElementById("visit") || document.querySelector("footer");
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor);
      else document.body.appendChild(sec);
      return wrap;
    }
    var testimonials = (Array.isArray(c.testimonials) ? c.testimonials : []).filter(function (t) { return t && t.name && t.text; });
    if (testimonials.length) {
      var tw = extraSection("testimonials", "Kind words", "What families say");
      testimonials.forEach(function (t) {
        var card = document.createElement("figure");
        card.style.cssText = "background:#fff;border:1px solid rgba(21,21,21,.12);border-radius:18px;padding:26px 28px;margin:0 0 16px";
        var q = document.createElement("blockquote"); q.textContent = t.text;
        q.style.cssText = "margin:0;font-family:'Cormorant Garamond',Georgia,serif;font-size:1.25rem;color:#3c3c3c;line-height:1.5";
        var who = document.createElement("figcaption"); who.textContent = t.name;
        who.style.cssText = "margin-top:12px;color:#b08d4f;letter-spacing:.12em;text-transform:uppercase;font-size:.8rem";
        card.appendChild(q); card.appendChild(who); tw.appendChild(card);
      });
    }
    var faqs = (Array.isArray(c.faqs) ? c.faqs : []).filter(function (f) { return f && f.question && f.answer; });
    if (faqs.length) {
      var fw = extraSection("faqs", "Good to know", "Questions, answered");
      faqs.forEach(function (f) {
        var d = document.createElement("details");
        d.style.cssText = "background:#fff;border:1px solid rgba(21,21,21,.12);border-radius:14px;padding:18px 22px;margin:0 0 12px";
        var sum = document.createElement("summary"); sum.textContent = f.question;
        sum.style.cssText = "cursor:pointer;font-weight:600;color:#151515";
        var a = document.createElement("p"); a.textContent = f.answer;
        a.style.cssText = "margin:10px 0 0;color:#3c3c3c";
        d.appendChild(sum); d.appendChild(a); fw.appendChild(d);
      });
    }

  }
})();
