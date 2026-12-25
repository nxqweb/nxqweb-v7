// For the browser checks in scripts/manual: the worst contrast first, as [contrast, which words]. Works on a saved client page that is open in Playwright.
// Every line of text against the pixels really behind it.
export async function readable(page) {
  const found = []; await page.addStyleTag({ content: "body *{transition:none!important}" }); // so a color that fades back in is never measured half way
  const [tall, view] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  for (let top = 0; top < tall; top += view * 0.75) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top); await page.waitForTimeout(150);
    const lines = await page.evaluate(() => [...document.querySelectorAll("body :is(h1,h2,h3,p,span,strong,small,a,button,label,blockquote,figcaption,li,dt,dd,b,summary,footer)")].filter((e) => {
      const r = e.getBoundingClientRect(); const bar = e.closest(".site-header"); const under = document.querySelector(".site-header").getBoundingClientRect().bottom + 18; // just below the bar its shadow passes over the page
      return [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.checkVisibility() && !e.closest("[aria-hidden=true],.sr-only") && r.width > 2 && r.top > (bar ? 0 : under) && r.bottom < innerHeight;
    }).map((e) => { const range = document.createRange(); range.selectNodeContents(e); const r = range.getBoundingClientRect(); const s = getComputedStyle(e); return { text: `${e.tagName} ${e.textContent.trim().slice(0, 24)}`, color: s.color, x: Math.max(0, r.x), y: r.y, w: Math.min(r.width, innerWidth - r.x), h: r.height, fade: Number(s.opacity) }; }).filter((r) => r.w > 1 && r.h > 1));
    const hide = await page.addStyleTag({ content: "body *{color:transparent!important;transition:none!important}img,.logo-badge{visibility:hidden!important}::before,::after{color:transparent!important}" });
    const shot = (await page.screenshot()).toString("base64"); await hide.evaluate((e) => e.remove());
    const values = await page.evaluate(async ([data, boxes]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); const i = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(i, 0, 0);
      const light = (rgb) => { const f = rgb.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
      return boxes.map((b) => {
        const d = g.getImageData(b.x, b.y, b.w, b.h).data; const ink = b.color.match(/[\d.]+/g).map(Number).slice(0, 3); let least = 99;
        for (let n = 0; n < d.length; n += 44) { const back = [d[n], d[n + 1], d[n + 2]]; const shown = ink.map((v, j) => v * b.fade + back[j] * (1 - b.fade)); const [p, q] = [light(shown), light(back)]; const now = (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); if (now < least) { least = now; b.behind = back; } }
        return [least, `${b.color} on ${b.behind} at ${Math.round(b.x)},${Math.round(b.y)}`];
      });
    }, [shot, lines]);
    values.forEach((v, i) => found.push([v[0], `${lines[i].text} (${v[1]}, scrolled ${Math.round(top)})`]));
  }
  return found.sort((a, b) => a[0] - b[0]);
}
