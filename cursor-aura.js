(() => {
  const desktop = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const touch = matchMedia("(any-pointer: coarse)");
  let stop;

  function updateAvailability() {
    if (desktop.matches && !touch.matches && !navigator.maxTouchPoints) {
      stop ??= startAura();
    } else {
      stop?.();
      stop = undefined;
    }
  }

  desktop.addEventListener("change", updateAvailability);
  touch.addEventListener("change", updateAvailability);
  updateAvailability();

  function startAura() {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;

    canvas.className = "cursor-aura";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);

    const events = new AbortController();
    const options = { passive: true, signal: events.signal };
    const interactive = [
      "a[href]", "button", "input", "select", "textarea", "label", "summary",
      "[contenteditable]:not([contenteditable='false'])", "[tabindex]",
      "[role='button']", "[role='link']", "audio[controls]", "video[controls]",
    ].join(",");
    const glyphs = ".:,;+=-*/\\|<>[]()#";
    const cellWidth = 9;
    const cellHeight = 12;
    const font = '12px "Aurelian Pixel 2 Mono"';
    const painted = [];
    const waves = [];
    let width, height, frame, lastFrame;
    let mouseX, mouseY, centerX, centerY;
    let overControl = false;
    let scatter = 0;
    let active = false;
    let fontRequested = false;

    function clear() {
      for (const [left, top, size] of painted) context.clearRect(left, top, size, size);
      painted.length = 0;
    }

    function resize() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5000000 / (width * height)));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      context.fillStyle = "#A9F38F";
      context.textAlign = "center";
      context.textBaseline = "middle";
      painted.length = 0;
    }

    function setPointer(event) {
      mouseX = event.clientX;
      mouseY = event.clientY;
      overControl = event.composedPath().some(node =>
        node instanceof Element && node.matches(interactive)
      );
      if (!active) {
        if (!width || !height) resize();
        centerX = mouseX;
        centerY = mouseY;
        active = true;
        lastFrame = 0;
      }
      if (!fontRequested) {
        fontRequested = true;
        document.fonts.load(font).catch(() => {});
      }
      frame ??= requestAnimationFrame(draw);
    }

    function reset() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      active = false;
      scatter = 0;
      waves.length = 0;
      clear();
    }

    function draw(now) {
      frame = undefined;
      if (document.hidden || !active) return;

      const elapsed = lastFrame ? Math.min(now - lastFrame, 50) : 16;
      lastFrame = now;
      const follow = 1 - Math.exp(-elapsed / 43);
      centerX += (mouseX - centerX) * follow;
      centerY += (mouseY - centerY) * follow;
      scatter += (Number(overControl) - scatter) * (1 - Math.exp(-elapsed / 70));

      clear();
      context.font = font + ", monospace";
      paintAura(now);

      for (let i = waves.length - 1; i >= 0; i--) {
        const { x, y, start, strength } = waves[i];
        const age = Math.max(0, (now - start) / 360);
        if (age >= 1) {
          waves.splice(i, 1);
          continue;
        }
        const radius = 13 + 59 * age;
        paintCells(x, y, radius + 9, now, (dx, dy, noise) => {
          if (noise % 100 > 70) return 0;
          const edge = Math.abs(Math.hypot(dx, dy) - radius);
          return Math.max(0, 1 - edge / 8) * (1 - age) * strength;
        });
      }
      frame = requestAnimationFrame(draw);
    }

    function paintAura(now) {
      const lagX = mouseX - centerX;
      const lagY = mouseY - centerY;
      const lag = Math.hypot(lagX, lagY);
      const axisX = lag ? lagX / lag : 1;
      const axisY = lag ? lagY / lag : 0;
      const stretch = 1 + Math.min(lag / 86, 0.6);
      const radius = 35 + 17 * scatter;
      const time = now / 1000;

      paintCells(centerX, centerY, (radius + 21) * stretch, now, (dx, dy, noise) => {
        if (noise % 100 < 13 + 61 * scatter) return 0;
        const along = (dx * axisX + dy * axisY) / stretch;
        const across = dy * axisX - dx * axisY;
        // Deform in screen coordinates so the contour doesn't spin as the mouse slows.
        const angle = Math.atan2(dy, dx);
        const drift = 4 * Math.sin(3 * angle + 1.8 * time) + 2.5 * Math.sin(5 * angle - 2.4 * time);
        const spread = scatter * ((noise % 17) - 8);
        const edge = Math.abs(Math.hypot(along, across) - radius - drift - spread);
        const cursorClearance = Math.min(1, Math.max(0, (Math.hypot(dx - lagX, dy - lagY) - 9) / 12));
        return Math.max(0, 1 - edge / 12) * cursorClearance *
          (0.32 + (noise % 47) / 100) * (1 - 0.78 * scatter);
      });
    }

    function paintCells(x, y, extent, now, opacityAt) {
      painted.push([x - extent - cellWidth, y - extent - cellWidth, (extent + cellWidth) * 2]);
      const firstCol = Math.max(0, Math.ceil((x - extent) / cellWidth));
      const firstRow = Math.max(0, Math.ceil((y - extent) / cellHeight));
      const lastCol = Math.floor(Math.min(width, x + extent) / cellWidth);
      const lastRow = Math.floor(Math.min(height, y + extent) / cellHeight);
      for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
          const px = col * cellWidth;
          const py = row * cellHeight;
          const seed = Math.imul(col, 374761393) ^ Math.imul(row, 668265263);
          const noise = Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0;
          const alpha = opacityAt(px - x, py - y, noise);
          if (alpha < 0.04) continue;
          const tick = Math.floor((now + noise % 240) / 165);
          const glyph = glyphs[((noise ^ Math.imul(tick, 2246822519)) >>> 0) % glyphs.length];
          context.globalAlpha = alpha;
          context.fillText(glyph, px, py);
        }
      }
    }

    window.addEventListener("pointermove", event => {
      if (event.pointerType === "mouse" && !document.hidden) setPointer(event);
    }, options);
    window.addEventListener("click", event => {
      if (!event.detail || (event.pointerType && event.pointerType !== "mouse") || document.hidden) return;
      setPointer(event);
      if (waves.length === 3) waves.shift();
      waves.push({ x: mouseX, y: mouseY, start: performance.now(), strength: overControl ? 0.2 : 0.7 });
    }, { ...options, capture: true });
    window.addEventListener("scroll", () => {
      if (active) overControl = Boolean(document.elementFromPoint(mouseX, mouseY)?.closest(interactive));
    }, { ...options, capture: true });
    document.documentElement.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse") reset();
    }, options);
    window.addEventListener("blur", reset, options);
    window.addEventListener("resize", resize, options);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) reset();
    }, options);

    return () => {
      reset();
      events.abort();
      canvas.remove();
    };
  }
})();
