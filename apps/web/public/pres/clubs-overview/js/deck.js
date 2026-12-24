const $ = (id) => document.getElementById(id);
const stage = $("stage"),
  slides = [...document.querySelectorAll("section")];
const phone = matchMedia("(max-width:820px)"),
  still = matchMedia("(prefers-reduced-motion:reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const live = (s) => s.classList.contains("on");
let cur = -1;

function fit() {
  stage.style.transform = phone.matches
    ? ""
    : `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

/* ---- slide demos: each runs while its slide is showing ---- */
const running = new Set();
async function loop(sec, turn) {
  if (still || running.has(sec)) return;
  running.add(sec);
  while (live(sec)) await turn();
  running.delete(sec);
}
async function type(el, text, sec) {
  for (let i = 1; i <= text.length && live(sec); i++) {
    el.textContent = text.slice(0, i);
    await wait(55);
  }
  el.textContent = text;
}
const bump = (el, v) => {
  el.textContent = v;
  el.classList.remove("tick");
  void el.offsetWidth;
  el.classList.add("tick");
};

const demos = {
  "two-sides"(sec) {
    const court = sec.querySelector(".court"),
      ball = $("ball");
    const fly = async (back) => {
      const w = court.clientWidth,
        h = court.clientHeight;
      const from = back ? [w * 0.74, h * 0.5] : [w * 0.26, h * 0.5],
        to = back ? [w * 0.26, h * 0.5] : [w * 0.74, h * 0.5];
      const n = 24,
        frames = Array.from({ length: n + 1 }, (_, k) => {
          const t = k / n,
            y = from[1] - Math.sin(Math.PI * t) * h * 0.4;
          return {
            transform: `translate(${from[0] + (to[0] - from[0]) * t}px,${y}px) rotate(${(back ? -1 : 1) * t * 400}deg) scale(${1 + Math.sin(Math.PI * t) * 0.35})`,
          };
        });
      await ball.animate(frames, {
        duration: 1500,
        fill: "forwards",
        easing: "linear",
      }).finished;
    };
    ball.style.transform = `translate(${court.clientWidth * 0.26}px,${court.clientHeight * 0.5}px)`;
    loop(sec, async () => {
      $("sayB").classList.remove("show");
      $("sayA").classList.add("show");
      await wait(1900);
      $("sayA").classList.remove("show");
      await fly(false);
      $("sayB").classList.add("show");
      await wait(1900);
      $("sayB").classList.remove("show");
      await fly(true);
    });
  },
  search(sec) {
    const res = [...sec.querySelectorAll(".res")],
      pops = [$("sp"), $("st")];
    const end = () => {
      $("qA").textContent = "Near me";
      $("qB").textContent = "Tuesday night";
      $("qC").textContent = "Clinics, games";
      $("qN").textContent = "3 results for Tuesday";
      res.forEach((r) => r.classList.add("show"));
      res[0].classList.add("hit");
      $("sn").textContent = 6;
      $("sm").style.width = "75%";
      res[0].querySelector(".go").textContent = "Booked";
      pops.forEach((p) => p.classList.add("show"));
    };
    if (still) return end();
    loop(sec, async () => {
      $("qA").textContent = "Anywhere";
      $("qB").textContent = "Any time";
      $("qC").textContent = "Anything";
      $("qN").textContent = "";
      res.forEach((r) => r.classList.remove("show", "hit"));
      res[0].querySelector(".go").textContent = "Book";
      $("sn").textContent = 5;
      $("sm").style.width = "62.5%";
      pops.forEach((p) => p.classList.remove("show"));
      await wait(1100);
      await type($("qA"), "Near me", sec);
      await type($("qB"), "Tuesday night", sec);
      await type($("qC"), "Clinics, games", sec);
      $("qN").textContent = "3 results for Tuesday";
      for (const r of res) {
        r.classList.add("show");
        await wait(130);
      }
      await wait(1000);
      res[0].classList.add("hit");
      await wait(900);
      res[0].querySelector(".go").textContent = "Booked";
      bump($("sn"), 6);
      $("sm").style.width = "75%";
      $("sp").classList.add("show");
      await wait(400);
      $("st").classList.add("show");
      for (let i = 0; i < 12 && live(sec); i++) await wait(500);
    });
  },
  "open-spot"(sec) {
    const f = $("fill"),
      t = $("fs"),
      full = "Full. All four are in range.";
    if (still) {
      f.classList.add("filled");
      t.textContent = full;
      return;
    }
    loop(sec, async () => {
      f.classList.remove("filled");
      t.textContent = "One spot open. Duna shows it to players in range.";
      await wait(2400);
      f.classList.add("filled");
      await wait(700);
      t.textContent = full;
      for (let i = 0; i < 10 && live(sec); i++) await wait(500);
    });
  },
  rating(sec) {
    if (still) return;
    const el = $("ringnum"),
      t0 = performance.now() + 500;
    (function step(t) {
      const k = Math.max(0, Math.min(1, (t - t0) / 1700));
      el.textContent = (4.54 + 0.08 * (1 - Math.pow(1 - k, 4))).toFixed(2);
      if (k < 1 && live(sec)) requestAnimationFrame(step);
      else el.textContent = "4.62";
    })(performance.now());
  },
  "game-day"(sec) {
    const a = $("sA"),
      b = $("sB"),
      points = "aababbaabaabab";
    loop(sec, async () => {
      let x = 14,
        y = 12;
      a.textContent = x;
      b.textContent = y;
      for (const p of points) {
        await wait(1500);
        if (!live(sec)) return;
        if (p === "a") bump(a, ++x);
        else bump(b, ++y);
        if (x === 21) break;
      }
      await wait(2600);
    });
  },
  lessons(sec) {
    if (still) return;
    const slots = [...$("slots").children].filter(
      (s) => !s.classList.contains("gone"),
    );
    let k = 2,
      up = true;
    loop(sec, async () => {
      await wait(1500);
      if (groupTouched) return;
      k = (k + 1) % slots.length;
      slots.forEach((s, j) => s.classList.toggle("pick", j === k));
      if (group >= 12) up = false;
      if (group <= 4) up = true;
      setGroup(group + (up ? 1 : -1));
    });
  },
  shop(sec) {
    const ok = $("okd");
    if (still) return;
    loop(sec, async () => {
      ok.style.visibility = "hidden";
      $("stk").textContent = "9 left";
      await wait(2600);
      ok.style.visibility = "";
      ok.classList.remove("tick");
      void ok.offsetWidth;
      ok.classList.add("tick");
      await wait(1600);
      $("stk").textContent = "8 left";
      for (let i = 0; i < 9 && live(sec); i++) await wait(500);
    });
  },
  "site-editor"(sec) {
    if (still) return;
    const w = $("edw"),
      t = $("edstep");
    loop(sec, async () => {
      w.classList.add("show");
      t.textContent = "Changing the page…";
      await wait(1500);
      t.textContent = "Building a preview…";
      await wait(1500);
      w.classList.remove("show");
      t.textContent = "Done. Ready to publish.";
      for (let i = 0; i < 12 && live(sec); i++) await wait(500);
    });
  },
  publish(sec) {
    if (still || phone.matches) return;
    const r = $("evr"),
      P = [...r.querySelectorAll("path")],
      I = (n) => r.querySelector(".e" + n),
      all = [...P, ...r.querySelectorAll(".evi")];
    loop(sec, async () => {
      r.classList.add("play");
      all.forEach((e) => e.classList.remove("in"));
      await wait(1100);
      for (const [p, n] of [
        [1, 2],
        [0, 1],
        [2, 3],
        [4, 4],
        [3, 5],
      ]) {
        if (!live(sec)) break;
        P[p].classList.add("in");
        await wait(420);
        I(n).classList.add("in");
        await wait(520);
      }
      I(6).classList.add("in");
      for (let i = 0; i < 24 && live(sec); i++) await wait(500);
    });
  },
  assistants(sec) {
    if (still) return;
    const w = $("asst"),
      q = $("aq"),
      st = $("as"),
      a = $("aa"),
      text = q.textContent;
    loop(sec, async () => {
      w.classList.add("play");
      st.classList.remove("in");
      a.classList.remove("in");
      q.textContent = "";
      await wait(900);
      await type(q, text, sec);
      await wait(400);
      st.classList.add("in", "busy");
      await wait(1900);
      st.classList.remove("busy");
      a.classList.add("in");
      for (let i = 0; i < 18 && live(sec); i++) await wait(500);
    });
  },
  payments(sec) {
    if (still) return;
    const c = $("coin2"),
      pay = sec.querySelector(".tl"),
      row = sec.querySelector(".hqv .ck"),
      hit = sec.querySelector(".hit"),
      half = sec.querySelector(".mid2");
    loop(sec, async () => {
      row.classList.add("wait");
      hit.style.opacity = 0;
      c.style.left = "0px";
      pay.style.transform = "translateY(-150px)";
      await wait(1700);
      pay.style.transform = "";
      await wait(2000);
      c.style.left = half.offsetLeft + "px";
      await wait(1100);
      row.classList.remove("wait");
      await wait(2400);
      c.style.left = "100%";
      if (c.parentElement)
        c.style.left =
          sec.querySelector(".pf").lastElementChild.offsetLeft + "px";
      await wait(1100);
      hit.style.opacity = 1;
      for (let i = 0; i < 9 && live(sec); i++) await wait(500);
    });
  },
  family(sec) {
    if (still) return;
    const t = $("co"),
      [a, b] = t.querySelectorAll(".ck");
    loop(sec, async () => {
      t.style.transform = "";
      a.classList.add("show");
      await wait(500);
      b.classList.remove("show");
      await wait(1900);
      b.classList.add("show");
      await wait(1100);
      a.classList.remove("show");
      b.classList.remove("show");
      await wait(2200);
      t.style.transform = "translateY(-338px)";
      await wait(4200);
    });
  },
  film(sec) {
    if (still) return;
    const m = $("shot"),
      D = [...m.querySelectorAll(".d")],
      F = [...m.querySelectorAll(".sf2 span")],
      T = [...m.querySelectorAll(".pc text")];
    const kind = (d) => d.classList[1].slice(1),
      out = (d) => d.classList.contains("o");
    const show = (keep, on) => {
      const I = D.filter((d) => {
          d.classList.toggle("off", !keep(d));
          return keep(d) && !out(d);
        }),
        n = I.length;
      F.forEach((f) => f.classList.toggle("no", !on.includes(f.dataset.k)));
      const p = (t) => (n ? Math.round((100 * I.filter(t).length) / n) : 0);
      const l = p((d) => d.dataset.x < 8 / 3),
        c = p((d) => d.dataset.x >= 8 / 3 && d.dataset.x < 16 / 3),
        deep = p((d) => d.dataset.y < 4);
      [l, c, n ? 100 - l - c : 0, deep, n ? 100 - deep : 0].forEach((v, i) => {
        T[i].textContent = v + "%";
      });
    };
    const every = ["a", "s", "t", "b", "in", "out"];
    loop(sec, async () => {
      m.classList.add("play");
      show(() => false, every);
      await wait(900);
      for (let i = 1; i <= D.length && live(sec); i++) {
        show((d) => D.indexOf(d) < i, every);
        await wait(38);
      }
      await wait(3600);
      show((d) => kind(d) === "a", ["a", "in", "out"]);
      await wait(3200);
      show((d) => kind(d) === "s", ["s", "in", "out"]);
      await wait(3000);
      show(out, ["a", "s", "t", "b", "out"]);
      await wait(2800);
      show(() => true, every);
      await wait(5200);
    });
  },
  vision(sec) {
    if (still) return;
    const v = $("vis"),
      L = [...v.querySelectorAll(".vl")],
      B = [...v.querySelectorAll(".vb")],
      R = [...v.querySelector(".vr").children],
      T = [...v.querySelectorAll(".vt")];
    loop(sec, async () => {
      v.classList.add("play");
      [...L, ...B, ...R, ...T].forEach((e) => e.classList.remove("in"));
      await wait(900);
      L.forEach((e) => e.classList.add("in"));
      await wait(1000);
      for (let i = 0; i < 4 && live(sec); i++) {
        R[i].classList.add("in");
        T[i].classList.add("in");
        await wait(450);
        B[i]?.classList.add("in");
        await wait(650);
      }
      for (let i = 0; i < 9 && live(sec); i++) await wait(500);
    });
  },
  members(sec) {
    if (still) return;
    const rows = [...$("led").children];
    loop(sec, async () => {
      rows.forEach((r) => r.classList.add("wait"));
      $("bal").textContent = 0;
      await wait(900);
      for (const r of rows) {
        r.classList.remove("wait");
        bump($("bal"), r.dataset.b);
        await wait(950);
      }
      for (let i = 0; i < 9 && live(sec); i++) await wait(500);
    });
  },
  arrival(sec) {
    const me = $("me"),
      done = $("arrive"),
      there = () => {
        me.style.left = "50%";
        me.style.top = "52%";
      };
    if (still) return;
    loop(sec, async () => {
      me.style.transition = "none";
      me.style.left = "6%";
      me.style.top = "88%";
      void me.offsetWidth;
      me.style.transition = "";
      done.classList.add("wait");
      $("hn").textContent = 13;
      $("ls").textContent = "2 minutes away";
      $("ls").classList.remove("ok");
      await wait(900);
      there();
      await wait(3400);
      done.classList.remove("wait");
      await wait(350);
      bump($("hn"), 14);
      $("ls").textContent = "Here";
      $("ls").classList.add("ok");
      for (let i = 0; i < 10 && live(sec); i++) await wait(500);
    });
  },
  tools(sec) {
    const ball = $("dball"),
      path = $("dpath"),
      len = path.getTotalLength();
    const spot = (el, x, y) =>
      el.setAttribute("transform", `translate(${x} ${y})`);
    const names = [
      [0, "Serve"],
      [0.33, "Pass"],
      [0.52, "Set"],
      [0.72, "Attack"],
    ];
    const at = (k) => {
      const p = path.getPointAtLength(len * k);
      ball.setAttribute("cx", p.x);
      ball.setAttribute("cy", p.y);
      const a = Math.min(1, Math.max(0, (k - 0.33) / 0.2)),
        b = Math.min(1, Math.max(0, (k - 0.5) / 0.2));
      spot($("pA"), 250 + 80 * a, 600 - 130 * a);
      spot($("pB"), 520 + 40 * b, 590 - 150 * b);
      $("dcap").textContent = names.filter((n) => k >= n[0]).pop()[1];
    };
    if (still) return at(0.6);
    loop(
      sec,
      () =>
        new Promise((done) => {
          const t0 = performance.now(),
            T = 6200;
          (function step(t) {
            const k = Math.min(1, Math.max(0, t - t0) / T);
            at(k);
            if (k < 1 && live(sec)) requestAnimationFrame(step);
            else setTimeout(done, 1100);
          })(t0);
        }),
    );
  },
  "ask-duna"(sec) {
    const card = $("prp"),
      btn = $("appr"),
      text = "Open Court 3 until 10 on Thursdays in January";
    if (still) return;
    loop(sec, async () => {
      card.classList.add("wait");
      card.classList.remove("ok");
      btn.textContent = "Approve";
      $("asked").textContent = "";
      await wait(800);
      await type($("asked"), text, sec);
      await wait(700);
      card.classList.remove("wait");
      await wait(3000);
      card.classList.add("ok");
      btn.textContent = "Approved";
      for (let i = 0; i < 8 && live(sec); i++) await wait(500);
    });
  },
  setup(sec) {
    if (still) return;
    const props = [...sec.querySelectorAll(".prop")],
      el = $("typed");
    loop(sec, async () => {
      props.forEach((p) => p.classList.remove("show", "ok"));
      el.textContent = "";
      await wait(900);
      await type(el, "yourclub.com", sec);
      await wait(500);
      for (const p of props) {
        p.classList.add("show");
        await wait(260);
      }
      await wait(500);
      for (const p of props) {
        p.classList.add("ok");
        await wait(330);
      }
      for (let i = 0; i < 14 && live(sec); i++) await wait(500);
    });
  },
};

/* a parent's answer changes the coach's count */
const ans = (at) => {
  $("ans").dataset.at = at;
};
function count(yes) {
  bump($("cn"), yes ? 10 : 9);
  $("cm").textContent = yes ? "I’m in" : "Can’t make it";
  $("cm").classList.toggle("ok", yes);
}
$("yes").onclick = () => {
  ans("in");
  count(true);
};
$("no").onclick = () => ans("why");
$("tell").onclick = () => {
  ans("ask");
  count(false);
};

/* a clinic's price per player drops as the group grows */
let group = 8,
  groupTouched = false;
$("heads").append(
  ...Array.from({ length: 12 }, () => document.createElement("i")),
);
function setGroup(n) {
  group = Math.max(4, Math.min(12, n));
  [...$("heads").children].forEach((h, k) =>
    h.classList.toggle("in", k < group),
  );
  $("gn").textContent = group;
  const credits = group < 6 ? 6 : group < 9 ? 5 : 4;
  if (+$("gc").textContent !== credits) bump($("gc"), credits);
}
setGroup(8);
$("gminus").onclick = () => {
  groupTouched = true;
  setGroup(group - 1);
};
$("gplus").onclick = () => {
  groupTouched = true;
  setGroup(group + 1);
};

/* pick a row, see the screen */
function explorer(name) {
  const list = $(name),
    view = $(name + "-view"),
    url = $(name + "-url"),
    btns = [...list.querySelectorAll("button")];
  let auto = !still,
    at = 0;
  const imgs = btns.map((b) => {
    const im = new Image();
    im.src = b.dataset.img;
    im.alt = b.querySelector("b").textContent + " screen";
    view.appendChild(im);
    return im;
  });
  const pick = (k) => {
    at = k;
    url.textContent = btns[k].dataset.url;
    btns.forEach((b, j) => {
      b.classList.toggle("sel", j === k);
      b.setAttribute("aria-pressed", j === k);
      imgs[j].classList.toggle("show", j === k);
    });
  };
  btns.forEach(
    (b, k) =>
      (b.onclick = () => {
        auto = false;
        pick(k);
      }),
  );
  pick(0);
  setInterval(() => {
    if (auto && live(list.closest("section"))) pick((at + 1) % btns.length);
  }, 4200);
}
explorer("sites");
explorer("club");

/* ---- moving between slides ---- */
function wake(sec) {
  const v = sec.querySelector("video");
  if (v && !still) {
    if (!v.src) {
      v.src = v.dataset.src;
      v.onplaying = () => v.classList.add("on");
    }
    if (!v.matches(".bg")) v.currentTime = 0;
    v.play().catch(() => {});
  }
  demos[sec.dataset.id]?.(sec);
}
function label(i) {
  $("count").textContent = `${i + 1} / ${slides.length}`;
  $("prog").style.width = ((i + 1) / slides.length) * 100 + "%";
  if ($("notes"))
    $("nlist").replaceChildren(
      ...slides[i].dataset.notes
        .split("|")
        .map((t) =>
          Object.assign(document.createElement("li"), { textContent: t }),
        ),
    );
  toc.forEach((b, k) =>
    k === i
      ? b.setAttribute("aria-current", "true")
      : b.removeAttribute("aria-current"),
  );
}
function show(i, push = true) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (phone.matches) {
    slides[i].scrollIntoView({ behavior: still ? "auto" : "smooth" });
    return;
  }
  if (i === cur) return;
  const old = slides[cur];
  slides.forEach((s, k) => {
    s.classList.remove("out");
    s.classList.toggle("on", k === i);
  });
  if (old) {
    old.classList.add("out");
    old.querySelector("video")?.pause();
    setTimeout(() => old.classList.remove("out"), 600);
  }
  cur = i;
  label(i);
  wake(slides[i]);
  if (push) {
    try {
      history.replaceState(null, "", "#" + slides[i].dataset.id);
    } catch (e) {}
  }
}
const toc = slides.map((s, i) => {
  const b = document.createElement("button");
  b.textContent = s.dataset.title;
  b.onclick = () => {
    $("toc").classList.remove("open");
    show(i);
  };
  $("toc").appendChild(b);
  return b;
});
const fromHash = () => {
  const k = slides.findIndex((s) => s.dataset.id === location.hash.slice(1));
  return k < 0 ? 0 : k;
};
addEventListener("hashchange", () => show(fromHash(), false));

const io = new IntersectionObserver(
  (es) => {
    if (!phone.matches) return;
    es.forEach((e) => {
      const s = e.target;
      if (e.isIntersecting) {
        if (!live(s)) {
          s.classList.add("on");
          wake(s);
        }
        cur = slides.indexOf(s);
        label(cur);
      } else {
        s.querySelector("video")?.pause();
      }
    });
  },
  { rootMargin: "-35% 0px -35% 0px" },
);
slides.forEach((s) => io.observe(s));
function mode() {
  fit();
  const at = cur < 0 ? fromHash() : cur;
  slides.forEach((s) => s.classList.remove("on", "out"));
  cur = -1;
  if (phone.matches) {
    if (at) slides[at].scrollIntoView();
    slides.forEach((s) => {
      io.unobserve(s);
      io.observe(s);
    });
  } else show(at, false);
}
phone.addEventListener("change", mode);
mode();

$("prev").onclick = () => show(cur - 1);
$("next").onclick = () => show(cur + 1);
const sheet = (a, b) => {
  $(b)?.classList.remove("open");
  $(a).classList.toggle("open");
};
if ($("nbtn")) $("nbtn").onclick = () => sheet("notes", "toc");
$("tbtn").onclick = () => sheet("toc", "notes");
$("fbtn").onclick = () => {
  try {
    (document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    )?.catch(() => {});
  } catch (e) {}
};
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const onButton = e.target.closest?.("button");
  if (e.key === "Escape") {
    $("notes")?.classList.remove("open");
    $("toc").classList.remove("open");
  } else if (e.key === "n" || e.key === "N") $("nbtn")?.click();
  else if (e.key === "o" || e.key === "O") $("tbtn").click();
  else if (e.key === "f" || e.key === "F") $("fbtn").click();
  else if (phone.matches) return;
  else if (
    e.key === "ArrowRight" ||
    e.key === "PageDown" ||
    (e.key === " " && !onButton)
  ) {
    e.preventDefault();
    show(cur + 1);
  } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
    e.preventDefault();
    show(cur - 1);
  } else if (e.key === "Home") show(0);
  else if (e.key === "End") show(slides.length - 1);
});
let tx = null;
addEventListener(
  "touchstart",
  (e) => {
    tx =
      e.touches.length > 1 || visualViewport?.scale > 1.02
        ? null
        : e.touches[0].clientX;
  },
  { passive: true },
);
addEventListener(
  "touchend",
  (e) => {
    if (tx === null || phone.matches) return;
    const d = e.changedTouches[0].clientX - tx;
    tx = null;
    if (Math.abs(d) > 60) show(cur + (d < 0 ? 1 : -1));
  },
  { passive: true },
);
let nap;
const awake = () => {
  document.body.classList.add("awake");
  clearTimeout(nap);
  nap = setTimeout(() => document.body.classList.remove("awake"), 2600);
};
addEventListener("pointermove", awake);
awake();
