// 日本の祝日（2007年以降の祝日法に準拠した計算。2020・2021年の五輪特例にも対応）
(function () {
  const cache = new Map();

  function nthMonday(y, m, n) { // m: 1-12
    const first = new Date(y, m - 1, 1).getDay();
    const offset = (8 - first) % 7; // 最初の月曜までの日数
    return 1 + offset + (n - 1) * 7;
  }
  function springEquinox(y) {
    return Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  }
  function autumnEquinox(y) {
    return Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  }
  const key = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  function build(y) {
    const h = new Map();
    const add = (m, d, name) => h.set(key(y, m, d), name);

    add(1, 1, '元日');
    add(1, nthMonday(y, 1, 2), '成人の日');
    add(2, 11, '建国記念の日');
    if (y >= 2020) add(2, 23, '天皇誕生日');
    add(3, springEquinox(y), '春分の日');
    add(4, 29, '昭和の日');
    add(5, 3, '憲法記念日');
    add(5, 4, 'みどりの日');
    add(5, 5, 'こどもの日');
    if (y === 2020) add(7, 23, '海の日');
    else if (y === 2021) add(7, 22, '海の日');
    else add(7, nthMonday(y, 7, 3), '海の日');
    if (y === 2020) add(8, 10, '山の日');
    else if (y === 2021) add(8, 8, '山の日');
    else if (y >= 2016) add(8, 11, '山の日');
    add(9, nthMonday(y, 9, 3), '敬老の日');
    add(9, autumnEquinox(y), '秋分の日');
    if (y === 2020) add(7, 24, 'スポーツの日');
    else if (y === 2021) add(7, 23, 'スポーツの日');
    else add(10, nthMonday(y, 10, 2), y >= 2020 ? 'スポーツの日' : '体育の日');
    add(11, 3, '文化の日');
    add(11, 23, '勤労感謝の日');
    if (y >= 1989 && y <= 2018) add(12, 23, '天皇誕生日');
    if (y === 2019) { add(5, 1, '天皇の即位の日'); add(10, 22, '即位礼正殿の儀の行われる日'); }

    // 国民の休日（祝日に挟まれた平日）
    const sorted = [...h.keys()].sort();
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = new Date(sorted[i] + 'T00:00');
      const b = new Date(sorted[i + 1] + 'T00:00');
      if ((b - a) / 86400000 === 2) {
        const mid = new Date(a); mid.setDate(mid.getDate() + 1);
        if (mid.getDay() !== 0) h.set(key(y, mid.getMonth() + 1, mid.getDate()), '国民の休日');
      }
    }
    // 振替休日（祝日が日曜なら、その後の最初の祝日でない日）
    for (const k of [...h.keys()].sort()) {
      const d = new Date(k + 'T00:00');
      if (d.getDay() === 0) {
        const n = new Date(d);
        do { n.setDate(n.getDate() + 1); } while (h.has(key(n.getFullYear(), n.getMonth() + 1, n.getDate())));
        if (n.getFullYear() === y) h.set(key(y, n.getMonth() + 1, n.getDate()), '振替休日');
      }
    }
    return h;
  }

  window.JPHolidays = {
    get(dateKey) {
      const y = +dateKey.slice(0, 4);
      if (!cache.has(y)) cache.set(y, build(y));
      return cache.get(y).get(dateKey) || null;
    }
  };
})();
