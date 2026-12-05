(() => {
  const desktop = matchMedia("(hover: hover) and (pointer: fine)");
  const mobile = matchMedia("(hover: none) and (pointer: coarse)");
  const touch = matchMedia("(any-pointer: coarse)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const font = '12px "Aurelian Pixel 2 Mono"';
  const brandColor = "#A9F38F";
  const glyphs = ".:,;+=-*/\\|<>[]()#";
  let activeMode;
  let stop;

  function updateAvailability() {
    let nextMode;
    if (!reducedMotion.matches) {
      if (desktop.matches && !touch.matches && !navigator.maxTouchPoints) nextMode = startAura;
      else if (mobile.matches) nextMode = startMobileBackground;
    }
    if (nextMode === activeMode) return;
    stop?.();
    activeMode = nextMode;
    stop = nextMode?.();
  }

  for (const query of [desktop, mobile, touch, reducedMotion]) {
    query.addEventListener("change", updateAvailability);
  }
  updateAvailability();

  function cellNoise(col, row) {
    const seed = Math.imul(col, 374761393) ^ Math.imul(row, 668265263);
    return Math.imul(seed ^ (seed >>> 13), 1274126177) >>> 0;
  }

  function paintCells(context, width, height, x, y, extent, now, opacityAt) {
    const cellWidth = 9;
    const cellHeight = 12;
    const firstCol = Math.max(0, Math.ceil((x - extent) / cellWidth));
    const firstRow = Math.max(0, Math.ceil((y - extent) / cellHeight));
    const lastCol = Math.floor(Math.min(width, x + extent) / cellWidth);
    const lastRow = Math.floor(Math.min(height, y + extent) / cellHeight);
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) {
        const px = col * cellWidth;
        const py = row * cellHeight;
        const noise = cellNoise(col, row);
        const alpha = opacityAt(px - x, py - y, noise);
        if (alpha < 0.04) continue;
        const tick = Math.floor((now + noise % 240) / 165);
        const glyph = glyphs[((noise ^ Math.imul(tick, 2246822519)) >>> 0) % glyphs.length];
        context.globalAlpha = alpha;
        context.fillText(glyph, px, py);
      }
    }
  }

  const waveDuration = 430;
  const wakeDuration = 230;
  const waveStartRadius = 16;
  const waveTravelDistance = 71;
  const waveEase = 1.6;

  function addWave(waves, x, y, strength) {
    if (waves.length === 3) waves.shift();
    waves.push({ x, y, start: performance.now(), strength });
  }

  function waveRadiusAt(age) {
    const remaining = Math.max(0, 1 - age / waveDuration);
    return waveStartRadius + waveTravelDistance * (1 - remaining ** waveEase);
  }

  function updateWaves(waves, now) {
    for (let i = waves.length - 1; i >= 0; i--) {
      const wave = waves[i];
      const age = Math.max(0, now - wave.start);
      if (age >= waveDuration + wakeDuration) {
        waves.splice(i, 1);
        continue;
      }
      wave.age = age;
      wave.radius = waveRadiusAt(age);
      wave.wakeOuter = wave.radius ** 2;
      wave.wakeInner = age >= wakeDuration ? waveRadiusAt(age - wakeDuration) ** 2 : 0;
    }
  }

  function wakeOpacity(x, y, waves) {
    let opacity = 1;
    for (const wave of waves) {
      const distanceSquared = (x - wave.x) ** 2 + (y - wave.y) ** 2;
      if (distanceSquared < wave.wakeInner || distanceSquared > wave.wakeOuter) continue;

      const travel = Math.max(0, (Math.sqrt(distanceSquared) - waveStartRadius) / waveTravelDistance);
      // Invert the radius easing to measure recovery from the moment the wave reached this cell.
      const crossedAt = waveDuration * (1 - Math.max(0, 1 - travel) ** (1 / waveEase));
      const recovery = Math.min(1, Math.max(0, (wave.age - crossedAt) / wakeDuration));
      opacity = Math.min(opacity, 0.06 + 0.94 * recovery ** 2);
    }
    return opacity;
  }

  function paintWaves(waves, now, paintArea) {
    for (let i = waves.length - 1; i >= 0; i--) {
      const { x, y, age, strength, radius } = waves[i];
      if (age >= waveDuration) continue;
      const fade = (1 - age / waveDuration) ** 0.7;
      paintArea(x, y, radius + 10, now, (dx, dy, noise) => {
        if (noise % 100 > 87) return 0;
        const distanceToFront = Math.hypot(dx, dy) - radius;
        const front = Math.max(0, 1 - Math.abs(distanceToFront) / 9);
        const echo = Math.max(0, 1 - Math.abs(distanceToFront + 13) / 7) * 0.32;
        return (front + echo) * fade * strength;
      });
    }
  }

  function fitCanvas(canvas, context, maxScale) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return { width, height };
    const scale = Math.min(devicePixelRatio || 1, maxScale, Math.sqrt(5000000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.fillStyle = brandColor;
    context.textAlign = "center";
    context.textBaseline = "middle";
    return { width, height };
  }

  function startMobileBackground() {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;

    canvas.className = "ascii-background";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    document.fonts.load(font).catch(() => {});

    const events = new AbortController();
    const options = { passive: true, signal: events.signal };
    const waves = [];
    let width, height, interval, frame, lastFrame;
    let elapsed = 0;

    function resize() {
      ({ width, height } = fitCanvas(canvas, context, 1.5));
      if (!document.hidden) tick();
    }

    function paintArea(...args) {
      paintCells(context, width, height, ...args);
    }

    function draw(now) {
      if (document.hidden || !width || !height) return;
      if (lastFrame !== undefined) elapsed += Math.max(0, Math.min(now - lastFrame, 100));
      lastFrame = now;
      updateWaves(waves, now);
      context.clearRect(0, 0, width, height);
      context.font = font + ", monospace";
      const step = 22;
      const drift = elapsed * 0.006;
      const rowOffset = Math.floor(drift / step);
      const yOffset = drift % step;
      for (let row = 0; row * step <= height + step; row++) {
        for (let col = 0; col * step < width; col++) {
          const noise = cellNoise(col, row + rowOffset);
          if (noise % 100 > 25) continue;
          const phase = elapsed / 1350 + (noise % 23) * 0.43;
          const x = col * step + step / 2;
          const y = Math.round(row * step - yOffset);
          context.globalAlpha = (0.14 + 0.15 * (1 + Math.sin(phase))) * wakeOpacity(x, y, waves);
          const tick = Math.floor((elapsed + noise % 1600) / 2200);
          const glyph = glyphs[(noise + tick) % glyphs.length];
          context.fillText(glyph, x, y);
        }
      }
      paintWaves(waves, now, paintArea);
    }

    function tick() {
      if (frame === undefined) draw(performance.now());
    }

    function animateTap(now) {
      frame = undefined;
      draw(now);
      if (waves.length && !document.hidden) frame = requestAnimationFrame(animateTap);
    }

    function pause() {
      clearInterval(interval);
      interval = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      lastFrame = undefined;
      waves.length = 0;
    }

    function updateVisibility() {
      if (document.hidden) {
        pause();
      } else {
        tick();
        interval ??= setInterval(tick, 1000 / 12);
      }
    }

    window.addEventListener("click", event => {
      if (!event.detail || document.hidden) return;
      addWave(waves, event.clientX, event.clientY, 0.86);
      frame ??= requestAnimationFrame(animateTap);
    }, { ...options, capture: true });
    window.addEventListener("resize", resize, options);
    document.addEventListener("visibilitychange", updateVisibility, options);
    ({ width, height } = fitCanvas(canvas, context, 1.5));
    updateVisibility();

    return () => {
      pause();
      events.abort();
      canvas.remove();
    };
  }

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
      ({ width, height } = fitCanvas(canvas, context, 2));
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
      updateWaves(waves, now);
      context.font = font + ", monospace";
      paintAura(now);

      paintWaves(waves, now, paintArea);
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

      paintArea(centerX, centerY, (radius + 21) * stretch, now, (dx, dy, noise) => {
        if (noise % 100 < 13 + 61 * scatter) return 0;
        const along = (dx * axisX + dy * axisY) / stretch;
        const across = dy * axisX - dx * axisY;
        // Deform in screen coordinates so the contour doesn't spin as the mouse slows.
        const angle = Math.atan2(dy, dx);
        const drift = 4 * Math.sin(3 * angle + 1.8 * time) + 2.5 * Math.sin(5 * angle - 2.4 * time);
        const spread = scatter * ((noise % 17) - 8);
        const edge = Math.abs(Math.hypot(along, across) - radius - drift - spread);
        const cursorClearance = Math.min(1, Math.max(0, (Math.hypot(dx - lagX, dy - lagY) - 9) / 12));
        const opacity = Math.max(0, 1 - edge / 12) * cursorClearance *
          (0.32 + (noise % 47) / 100) * (1 - 0.78 * scatter);
        if (opacity < 0.04) return 0;
        return opacity * wakeOpacity(centerX + dx, centerY + dy, waves);
      });
    }

    function paintArea(x, y, extent, now, opacityAt) {
      const padding = 9;
      painted.push([x - extent - padding, y - extent - padding, (extent + padding) * 2]);
      paintCells(context, width, height, x, y, extent, now, opacityAt);
    }

    window.addEventListener("pointermove", event => {
      if (event.pointerType === "mouse" && !document.hidden) setPointer(event);
    }, options);
    window.addEventListener("click", event => {
      if (!event.detail || (event.pointerType && event.pointerType !== "mouse") || document.hidden) return;
      setPointer(event);
      addWave(waves, mouseX, mouseY, overControl ? 0.27 : 0.98);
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
