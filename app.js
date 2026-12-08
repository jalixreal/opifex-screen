/* Opifex Screen — 60fps Studio Compositor + Spring Auto-Zoom + Local WebM Recorder */
(function () {
  const canvas = document.getElementById('studio-canvas');
  const ctx = canvas.getContext('2d');
  const screenVideo = document.getElementById('screen-video');
  const webcamVideo = document.getElementById('webcam-video');

  const btnPick = document.getElementById('btn-pick-screen');
  const btnWebcam = document.getElementById('btn-webcam');
  const btnRecord = document.getElementById('btn-record');
  const btnDownload = document.getElementById('btn-download');
  const recStatus = document.getElementById('rec-status');
  const recTimer = document.getElementById('rec-timer');
  const recHint = document.getElementById('rec-hint');
  const resLabel = document.getElementById('res-label');
  const exportInfo = document.getElementById('export-info');

  const WALLPAPERS = [
    { name: 'Opifex Violet', stops: ['#120c28', '#3c257d', '#7c6cff'] },
    { name: 'Cyber Ocean', stops: ['#071324', '#0e4166', '#38bdf8'] },
    { name: 'Sunset Rose', stops: ['#1f0b1e', '#831843', '#fb7185'] },
    { name: 'Emerald Aurora', stops: ['#061c1a', '#0f5132', '#3ddc97'] },
    { name: 'Solar Amber', stops: ['#1c1108', '#9a3412', '#f59e0b'] },
    { name: 'Midnight Indigo', stops: ['#090b18', '#1e1b4b', '#6366f1'] },
    { name: 'Carbon Minimal', stops: ['#0d0d12', '#1a1a24', '#272736'] },
    { name: 'Cotton Candy', stops: ['#1e1b4b', '#9333ea', '#ec4899'] },
  ];

  const RATIOS = {
    '16:9': [1280, 720],
    '9:16': [720, 1280],
    '1:1': [1080, 1080],
    '4:3': [1200, 900],
  };

  const state = {
    ratio: '16:9',
    bgIdx: 0,
    padding: 72,
    radius: 18,
    shadow: 48,
    windowBar: true,
    clickRipple: true,
    zoom: 1,
    targetZoom: 1,
    focusX: 0.5,
    focusY: 0.5,
    targetFocusX: 0.5,
    targetFocusY: 0.5,
    hasScreen: false,
    hasWebcam: false,
    recording: false,
    recStart: 0,
    ripples: [],
  };

  let screenStream = null;
  let webcamStream = null;
  let recorder = null;
  let recordedChunks = [];
  let downloadUrl = null;

  // Render wallpaper swatches
  const bgGrid = document.getElementById('bg-grid');
  WALLPAPERS.forEach((wp, idx) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'bg-swatch' + (idx === 0 ? ' active' : '');
    el.title = wp.name;
    el.style.background = `linear-gradient(135deg, ${wp.stops.join(', ')})`;
    el.addEventListener('click', () => {
      state.bgIdx = idx;
      document.querySelectorAll('.bg-swatch').forEach((s, i) => s.classList.toggle('active', i === idx));
    });
    bgGrid.appendChild(el);
  });

  // Ratio buttons
  document.querySelectorAll('#ratio-group .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ratio = btn.dataset.ratio;
      const [w, h] = RATIOS[state.ratio];
      canvas.width = w;
      canvas.height = h;
      resLabel.textContent = `${w} × ${h} · 60 FPS`;
      document.querySelectorAll('#ratio-group .pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  // Sliders & checkboxes
  document.getElementById('sl-pad').addEventListener('input', (e) => {
    state.padding = Number(e.target.value);
    document.getElementById('val-pad').textContent = `${state.padding}px`;
  });
  document.getElementById('sl-rad').addEventListener('input', (e) => {
    state.radius = Number(e.target.value);
    document.getElementById('val-rad').textContent = `${state.radius}px`;
  });
  document.getElementById('sl-shd').addEventListener('input', (e) => {
    state.shadow = Number(e.target.value);
    document.getElementById('val-shd').textContent = `${state.shadow}%`;
  });
  document.getElementById('chk-chrome').addEventListener('change', (e) => { state.windowBar = e.target.checked; });
  document.getElementById('chk-cursor').addEventListener('change', (e) => { state.clickRipple = e.target.checked; });

  // Zoom controls
  document.querySelectorAll('[data-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.targetZoom = Number(btn.dataset.zoom);
      document.querySelectorAll('[data-zoom]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });
  document.getElementById('btn-reset-zoom').addEventListener('click', () => {
    state.targetZoom = 1;
    state.targetFocusX = 0.5;
    state.targetFocusY = 0.5;
    document.querySelectorAll('[data-zoom]').forEach((b) => b.classList.toggle('active', b.dataset.zoom === '1'));
  });

  // Click canvas -> Spring zoom directly to clicked point!
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width;
    const ny = (e.clientY - r.top) / r.height;
    state.targetFocusX = Math.max(0.15, Math.min(0.85, nx));
    state.targetFocusY = Math.max(0.15, Math.min(0.85, ny));
    state.targetZoom = state.targetZoom > 1.1 ? 1 : 1.85;
    if (state.clickRipple) {
      state.ripples.push({ x: nx * canvas.width, y: ny * canvas.height, age: 0 });
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key.toLowerCase() === 'z') {
      state.targetZoom = state.targetZoom > 1.1 ? 1 : 1.85;
    } else if (e.code === 'Space') {
      e.preventDefault();
      btnRecord.click();
    }
  });

  // Select Screen
  btnPick.addEventListener('click', async () => {
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 }, cursor: 'always' },
        audio: true,
      });
      screenVideo.srcObject = screenStream;
      await screenVideo.play();
      state.hasScreen = true;
      btnPick.classList.add('active');
      btnPick.textContent = '🖥️ Screen Ready';
      recHint.textContent = 'Live Screen Capture';
      screenStream.getVideoTracks()[0].addEventListener('ended', () => {
        state.hasScreen = false;
        btnPick.classList.remove('active');
        btnPick.textContent = '🖥️ Select Screen';
        recHint.textContent = 'Preview Mode';
      });
    } catch {}
  });

  // Toggle Webcam Bubble
  btnWebcam.addEventListener('click', async () => {
    if (state.hasWebcam && webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop());
      webcamStream = null;
      state.hasWebcam = false;
      btnWebcam.classList.remove('active');
      return;
    }
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 480 }, audio: false });
      webcamVideo.srcObject = webcamStream;
      await webcamVideo.play();
      state.hasWebcam = true;
      btnWebcam.classList.add('active');
    } catch {
      alert('No webcam detected.');
    }
  });

  // Start / Stop Recording
  btnRecord.addEventListener('click', async () => {
    if (state.recording) {
      recorder?.stop();
      return;
    }
    if (!state.hasScreen) {
      // Allow recording the live demo or prompt screen capture
      try {
        await btnPick.click();
      } catch {}
    }

    const canvasStream = canvas.captureStream(60);
    if (screenStream) {
      screenStream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
    }

    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';

    recordedChunks = [];
    recorder = new MediaRecorder(canvasStream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    recorder.ondataavailable = (ev) => { if (ev.data.size > 0) recordedChunks.push(ev.data); };
    recorder.onstop = () => {
      state.recording = false;
      recStatus.classList.remove('recording');
      btnRecord.classList.remove('recording');
      btnRecord.textContent = '⏺ Start Recording';
      recHint.textContent = 'Export Ready!';
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      const blob = new Blob(recordedChunks, { type: mime });
      downloadUrl = URL.createObjectURL(blob);
      btnDownload.classList.remove('hidden');
      exportInfo.textContent = `Ready: ${(blob.size / (1024 * 1024)).toFixed(2)} MB · 60fps WebM (zero watermark).`;
    };

    recorder.start(200);
    state.recording = true;
    state.recStart = performance.now();
    recStatus.classList.add('recording');
    btnRecord.classList.add('recording');
    btnRecord.textContent = '⏹ Stop Recording';
    recHint.textContent = 'REC 60fps';
    btnDownload.classList.add('hidden');
  });

  btnDownload.addEventListener('click', () => {
    if (!downloadUrl) return;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `opifex-screen-${Date.now()}.webm`;
    a.click();
  });

  // Helper: Rounded Rect Path
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Animated Built-In Demo Screen (so visitors see a gorgeous live demo immediately!)
  function drawDemoContent(x, y, w, h, now) {
    ctx.fillStyle = '#0a0a12';
    ctx.fillRect(x, y, w, h);

    // Subtle glowing orb inside demo
    const gx = x + w * (0.5 + Math.sin(now * 0.0008) * 0.16);
    const gy = y + h * 0.42;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, w * 0.42);
    g.addColorStop(0, 'rgba(124, 108, 255, 0.34)');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(w * 0.044)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Opifex Screen Studio', x + w / 2, y + h * 0.44);

    ctx.fillStyle = '#a5a5bc';
    ctx.font = `400 ${Math.round(w * 0.02)}px Inter, sans-serif`;
    ctx.fillText('Click "Select Screen" to record · Click anywhere to test Spring Auto-Zoom', x + w / 2, y + h * 0.53);

    // Live animated code pill
    const pw = w * 0.42, ph = h * 0.095;
    ctx.fillStyle = 'rgba(124, 108, 255, 0.16)';
    ctx.strokeStyle = 'rgba(165, 148, 255, 0.45)';
    ctx.lineWidth = 1.5;
    roundRect(x + (w - pw) / 2, y + h * 0.62, pw, ph, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c6baff';
    ctx.font = `500 ${Math.round(w * 0.017)}px "JetBrains Mono", monospace`;
    ctx.fillText('100% Free · Zero Watermark · 60 FPS', x + w / 2, y + h * 0.62 + ph * 0.62);
    ctx.textAlign = 'left';
  }

  // Main 60fps Compositor Loop
  function render(now) {
    requestAnimationFrame(render);
    const W = canvas.width;
    const H = canvas.height;

    // Update timer
    if (state.recording) {
      const sec = Math.floor((now - state.recStart) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      recTimer.textContent = `${mm}:${ss}`;
    }

    // Smooth Spring Interpolation for Camera Zoom & Focus
    state.zoom += (state.targetZoom - state.zoom) * 0.11;
    state.focusX += (state.targetFocusX - state.focusX) * 0.11;
    state.focusY += (state.targetFocusY - state.focusY) * 0.11;

    ctx.save();
    // Apply Spring Camera Transform
    const cx = W * state.focusX;
    const cy = H * state.focusY;
    ctx.translate(W / 2, H / 2);
    ctx.scale(state.zoom, state.zoom);
    ctx.translate(-cx, -cy);

    // 1. Studio Wallpaper
    const wp = WALLPAPERS[state.bgIdx];
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, wp.stops[0]);
    grad.addColorStop(0.55, wp.stops[1]);
    grad.addColorStop(1, wp.stops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(-W, -H, W * 3, H * 3);

    // 2. Framed Screen / Demo Window
    const pad = state.padding;
    const barH = state.windowBar ? 34 : 0;
    const boxW = W - pad * 2;
    const boxH = H - pad * 2;

    // Fit source aspect nicely inside box
    let drawW = boxW, drawH = boxH;
    if (state.hasScreen && screenVideo.videoWidth > 0) {
      const srcAspect = screenVideo.videoWidth / screenVideo.videoHeight;
      const boxAspect = boxW / (boxH - barH);
      if (srcAspect > boxAspect) {
        drawW = boxW;
        drawH = drawW / srcAspect + barH;
      } else {
        drawH = boxH;
        drawW = (drawH - barH) * srcAspect;
      }
    }
    const fx = (W - drawW) / 2;
    const fy = (H - drawH) / 2;

    // Deep drop shadow
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${(state.shadow / 100) * 0.85})`;
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 22;
    roundRect(fx, fy, drawW, drawH, state.radius);
    ctx.fillStyle = '#0c0c14';
    ctx.fill();
    ctx.restore();

    // Clip to rounded window
    ctx.save();
    roundRect(fx, fy, drawW, drawH, state.radius);
    ctx.clip();

    if (state.windowBar) {
      ctx.fillStyle = '#151522';
      ctx.fillRect(fx, fy, drawW, barH);
      ['#ff5f56', '#ffbd2e', '#27c93f'].forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(fx + 18 + i * 18, fy + barH / 2, 5.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    if (state.hasScreen && screenVideo.readyState >= 2) {
      ctx.drawImage(screenVideo, fx, fy + barH, drawW, drawH - barH);
    } else {
      drawDemoContent(fx, fy + barH, drawW, drawH - barH, now);
    }
    ctx.restore();

    // Crisp hairline border
    roundRect(fx, fy, drawW, drawH, state.radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Click zoom ripples
    for (let i = state.ripples.length - 1; i >= 0; i--) {
      const rp = state.ripples[i];
      rp.age += 0.035;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, 12 + rp.age * 48, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(198, 186, 255, ${Math.max(0, 1 - rp.age)})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      if (rp.age >= 1) state.ripples.splice(i, 1);
    }

    ctx.restore();

    // 3. Optional Webcam Circle Bubble (Fixed screen-space bottom-left)
    if (state.hasWebcam && webcamVideo.readyState >= 2) {
      const r = Math.min(W, H) * 0.11;
      const bx = r + 32;
      const by = H - r - 32;
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(webcamVideo, bx - r, by - r, r * 2, r * 2);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#7c6cff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
  }
  requestAnimationFrame(render);
})();
