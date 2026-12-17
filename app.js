(() => {
  'use strict';

  const lockScreen = document.getElementById('lockScreen');
  const lockCard = document.getElementById('lockCard');
  const readyCard = document.getElementById('readyCard');
  const lockForm = document.getElementById('lockForm');
  const pinInput = document.getElementById('pinInput');
  const pinWrap = document.getElementById('pinWrap');
  const pinError = document.getElementById('pinError');
  const unlockBtn = document.getElementById('unlockBtn');
  const readyTitle = document.getElementById('readyTitle');
  const readySub = document.getElementById('readySub');
  const loaderFill = document.getElementById('loaderFill');
  const loaderStatus = document.getElementById('loaderStatus');
  const startBtn = document.getElementById('startBtn');

  const storiesScreen = document.getElementById('storiesScreen');
  const progressBar = document.getElementById('progressBar');
  const slidesViewport = document.getElementById('slidesViewport');
  const brandText = document.getElementById('brandText');
  const musicBtn = document.getElementById('musicBtn');
  const eqIcon = document.getElementById('eqIcon');
  const musicLabel = document.getElementById('musicLabel');
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseIcon = document.getElementById('pauseIcon');
  const tapPrev = document.getElementById('tapPrev');
  const tapNext = document.getElementById('tapNext');
  const slideHint = document.getElementById('slideHint');
  const bgAudio = document.getElementById('bgAudio');
  const fxCanvas = document.getElementById('fxCanvas');

  let cryptoKey = null;
  let content = null;
  let manifest = null;
  const blobUrls = new Map();

  // Story state
  let slides = [];
  let slideEls = [];
  let progFills = [];
  let current = 0;
  let isPaused = false;
  let isMuted = false;
  let elapsed = 0;
  let lastTick = 0;
  let rafId = null;
  let holdTimer = null;
  let wasHold = false;
  let hintHidden = false;
  let loveCount = 0;

  // Helpers
  const b64ToBytes = (b64) => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  async function deriveKey(password, saltB64, iterations) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password.trim()),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(saltB64),
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
  }

  async function decryptFile(url, key, cacheMode = 'force-cache') {
    const res = await fetch(url, { cache: cacheMode });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = new Uint8Array(await res.arrayBuffer());
    const iv = buf.slice(0, 12);
    const data = buf.slice(12);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  }

  async function loadAsset(id, mime) {
    if (blobUrls.has(id)) return blobUrls.get(id);
    const plain = await decryptFile(`data/${id}.enc`, cryptoKey);
    const url = URL.createObjectURL(new Blob([plain], { type: mime }));
    blobUrls.set(id, url);
    // Attach to any img tags waiting for this asset
    document.querySelectorAll(`img[data-asset="${id}"]`).forEach((img) => {
      img.src = url;
      img.classList.remove('pending-img');
    });
    return url;
  }

  function showPinError(msg) {
    pinError.textContent = msg;
    pinWrap.classList.remove('shake');
    void pinWrap.offsetWidth;
    pinWrap.classList.add('shake');
    pinInput.select();
  }

  // Unlock submit
  lockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = pinInput.value.replace(/\D/g, '');
    if (!pin) return;

    pinError.textContent = '';
    unlockBtn.disabled = true;
    unlockBtn.querySelector('.btn-label').textContent = 'Comprobando…';

    try {
      if (!window.crypto || !window.crypto.subtle) {
        showPinError('Abre este enlace usando HTTPS o localhost.');
        return;
      }
      if (!manifest) {
        const mRes = await fetch('data/manifest.json');
        manifest = await mRes.json();
      }
      const key = await deriveKey(pin, manifest.salt, manifest.iterations);
      const plainContent = await decryptFile('data/c.enc?v=2', key, 'no-cache');
      content = JSON.parse(new TextDecoder().decode(plainContent));
      cryptoKey = key;

      // Success! Transition to ready card
      lockCard.classList.add('hidden');
      readyCard.classList.remove('hidden');
      readyTitle.textContent = content.readyTitle;
      readySub.textContent = content.readySub;
      brandText.textContent = content.brand || 'WRAPPED 2026';

      buildSlides();
      await preloadInitial();
    } catch (err) {
      showPinError('Mmm… esa no es nuestra fecha.');
      unlockBtn.disabled = false;
      unlockBtn.querySelector('.btn-label').textContent = 'Abrir regalo';
    }
  });

  async function preloadInitial() {
    const priority = ['p07', 'p09', 'p01', 'p02', 'p03'];
    const allPhotos = [];
    for (let i = 1; i <= 21; i++) allPhotos.push('p' + String(i).padStart(2, '0'));
    const rest = allPhotos.filter((id) => !priority.includes(id));

    let done = 0;
    const totalInit = priority.length + 1; // + audio
    const bump = (label) => {
      done++;
      const pct = Math.min(100, Math.round((done / totalInit) * 100));
      loaderFill.style.width = pct + '%';
      loaderStatus.textContent = label;
    };

    // Load priority photos and audio in parallel
    await Promise.all([
      ...priority.map(async (id) => {
        await loadAsset(id, 'image/jpeg');
        bump('Preparando tus fotos…');
      }),
      (async () => {
        try {
          const audioUrl = await loadAsset('a', 'audio/mpeg');
          bgAudio.src = audioUrl;
          bgAudio.volume = 0.85;
          bump('Preparando la música…');
        } catch {
          bump('Casi listo…');
        }
      })()
    ]);

    loaderFill.style.width = '100%';
    loaderStatus.textContent = '¡Todo listo!';
    startBtn.classList.remove('hidden');

    // Decrypt remaining photos quietly in background
    (async () => {
      const batchSize = 4;
      for (let i = 0; i < rest.length; i += batchSize) {
        await Promise.all(rest.slice(i, i + batchSize).map((id) => loadAsset(id, 'image/jpeg').catch(() => {})));
      }
    })();
  }

  startBtn.addEventListener('click', () => {
    // Play synchronously inside user gesture for iOS Safari
    if (bgAudio.src) {
      bgAudio.play().then(() => {
        isMuted = false;
        updateMusicUI();
      }).catch(() => {
        isMuted = true;
        updateMusicUI();
      });
    }
    lockScreen.classList.add('hidden');
    storiesScreen.classList.remove('hidden');
    initFxCanvas();
    goToSlide(0);
    lastTick = performance.now();
    rafId = requestAnimationFrame(tick);
  });

  function updateMusicUI() {
    if (isMuted || bgAudio.paused) {
      eqIcon.classList.add('muted');
      musicLabel.textContent = 'Sin sonido';
    } else {
      eqIcon.classList.remove('muted');
      musicLabel.textContent = content?.songShort || 'Música';
    }
  }

  musicBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!bgAudio.src) return;
    if (bgAudio.paused) {
      bgAudio.muted = false;
      bgAudio.play().then(() => { isMuted = false; updateMusicUI(); }).catch(() => {});
    } else {
      isMuted = !isMuted;
      bgAudio.muted = isMuted;
      updateMusicUI();
    }
  });

  pauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setPaused(!isPaused);
  });

  function setPaused(val) {
    isPaused = val;
    pauseIcon.textContent = isPaused ? '▶' : '❚❚';
  }

  function imgTag(id, pos = '50% 50%', alt = '', cls = '') {
    const src = blobUrls.get(id) || '';
    const pending = src ? '' : 'pending-img';
    return `<img data-asset="${id}" ${src ? `src="${src}"` : ''} alt="${alt}" class="${cls} ${pending}" style="object-position:${pos}" />`;
  }

  function daysTogether(isoStart) {
    const start = new Date(isoStart + 'T00:00:00');
    const now = new Date();
    const diff = Math.floor((now - start) / 86400000);
    return Math.max(diff, 2557);
  }

  function buildSlides() {
    const c = content;
    const days = daysTogether(c.startDate);

    slides = [
      // 1. Cover
      {
        theme: 'theme-cover',
        duration: 8500,
        html: `
          ${imgTag('p07', '50% 68%', 'Portada', 'bg-photo')}
          <div class="bg-scrim"></div>
          <div class="eyebrow anim d1">✨ ${c.eyebrowCover}</div>
          <div class="cover-bottom">
            <h1 class="title-xl anim d2">${c.titleMain}</h1>
            <p class="subtitle anim d3">${c.titleSub}</p>
            <div class="names-pill anim d4">${c.namesBadge}</div>
          </div>
        `
      },
      // 2. Days counter
      {
        theme: 'theme-love',
        duration: 8500,
        html: `
          ${imgTag('p09', '50% 35%', 'Nosotros', 'bg-photo')}
          <div class="bg-scrim soft"></div>
          <div class="eyebrow anim d1">❤️ ${c.s2.eyebrow}</div>
          <div class="counter-box anim d2">
            <p style="font-size:13.5px;color:rgba(255,255,255,0.8)">${c.s2.pre}</p>
            <div class="big-num" data-count="${days}">0</div>
            <p style="font-size:15px;font-weight:700">${c.s2.unit}</p>
            <div class="years-tag">${c.s2.badge}</div>
            <p class="subtitle" style="margin-top:14px">${c.s2.note}</p>
          </div>
          <div class="footer-note anim d3">${c.s2.footer}</div>
        `
      },
      // 3. Chapter 1: p01, p02, p03
      {
        theme: 'theme-arg',
        duration: 9500,
        html: `
          <div>
            <div class="eyebrow anim d1">🇦🇷 ${c.s3.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s3.title}</h2>
          </div>
          <div class="polaroid-grid-3 anim d3">
            <div class="p-card">${imgTag('p02', '50% 45%')}<span class="p-cap">${c.s3.caps[0]}</span></div>
            <div class="p-card">${imgTag('p01', '50% 35%')}<span class="p-cap">${c.s3.caps[1]}</span></div>
            <div class="p-card">${imgTag('p03', '50% 20%')}<span class="p-cap">${c.s3.caps[2]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s3.note}</p>
        `
      },
      // 4. March nature & fun: p04, p05
      {
        theme: 'theme-fun',
        duration: 8500,
        html: `
          <div>
            <div class="eyebrow anim d1">✨ ${c.s4.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s4.title}</h2>
          </div>
          <div class="duo-cols anim d3">
            <div class="polaroid-classic tilt-l">${imgTag('p04', '50% 42%')}<span class="hand">${c.s4.caps[0]}</span></div>
            <div class="polaroid-classic tilt-r">${imgTag('p05', '50% 48%')}<span class="hand">${c.s4.caps[1]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s4.note}</p>
        `
      },
      // 5. Trip highlight: p06
      {
        theme: 'theme-desert',
        duration: 8500,
        html: `
          <div>
            <div class="eyebrow anim d1">🏜️ ${c.s5.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s5.title}</h2>
          </div>
          <div class="hero-frame anim d3">
            ${imgTag('p06', '50% 28%')}
            <div class="hero-badge">${c.s5.badge}</div>
          </div>
          <p class="footer-note anim d4">${c.s5.note}</p>
        `
      },
      // 6. Kilometers
      {
        theme: 'theme-km',
        duration: 9500,
        html: `
          <div>
            <div class="eyebrow anim d1">🌍 ${c.s6.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s6.title}</h2>
          </div>
          <div class="km-list">
            <div class="km-card anim d2">
              <div class="km-top">
                <span class="km-label">✈️ Volando</span>
                <span class="km-val accent-cyan"><span data-count="11500">0</span> km</span>
              </div>
              <div class="km-bar"><div class="km-bar-fill" style="--w:100%;background:linear-gradient(90deg,#22d3ee,#818cf8)"></div></div>
            </div>
            <div class="km-card anim d3">
              <div class="km-top">
                <span class="km-label">🚗 En coche</span>
                <span class="km-val accent-pink"><span data-count="9500">0</span> km</span>
              </div>
              <div class="km-bar"><div class="km-bar-fill" style="--w:83%;background:linear-gradient(90deg,#ff2e93,#fb7185)"></div></div>
            </div>
            <div class="km-card anim d4">
              <div class="km-top">
                <span class="km-label">🥾 Caminando</span>
                <span class="km-val accent-gold"><span data-count="550">0</span> km</span>
              </div>
              <div class="km-bar"><div class="km-bar-fill" style="--w:22%;background:linear-gradient(90deg,#fbbf24,#f97316)"></div></div>
            </div>
            <div class="km-total anim d5">
              ${c.s6.totalPre} <strong>21.550 km</strong><br />
              <span>${c.s6.totalPost}</span>
            </div>
          </div>
          <div class="footer-note anim d5">${c.s6.footer}</div>
        `
      },
      // 7. Stats & plans
      {
        theme: 'theme-stats',
        duration: 9500,
        html: `
          <div>
            <div class="eyebrow anim d1">📊 ${c.s7.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s7.title}</h2>
          </div>
          <div class="stats-grid">
            <div class="stat-tile wide anim d2">
              <span class="stat-emoji">🎸</span>
              <span class="stat-num accent-green" data-count="3">0</span>
              <span class="stat-name">Conciertos inolvidables</span>
              <span class="stat-note">${c.s7.concertNote}</span>
            </div>
            <div class="stat-tile anim d3">
              <span class="stat-emoji">🏔️</span>
              <span class="stat-num accent-gold" data-count="10">0</span>
              <span class="stat-name">Excursiones</span>
            </div>
            <div class="stat-tile anim d3">
              <span class="stat-emoji">🚴</span>
              <span class="stat-num accent-cyan" data-count="20">0</span>
              <span class="stat-name">Salidas en bici</span>
            </div>
            <div class="stat-tile wide anim d4" style="background:rgba(255,255,255,0.1)">
              <span class="stat-emoji">🥐</span>
              <span class="stat-num accent-pink">∞</span>
              <span class="stat-name">Meriendas y comidas ricas</span>
              <span class="stat-note">${c.s7.foodNote}</span>
            </div>
          </div>
          <p class="footer-note anim d5">${c.s7.footer}</p>
        `
      },
      // 8. Two wheels: p08, p17
      {
        theme: 'theme-bike',
        duration: 8500,
        html: `
          <div>
            <div class="eyebrow anim d1">🚴 ${c.s8.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s8.title}</h2>
          </div>
          <div class="duo-grid anim d3">
            <div class="p-card">${imgTag('p08', '50% 48%')}<span class="p-cap">${c.s8.caps[0]}</span></div>
            <div class="p-card">${imgTag('p17', '50% 45%')}<span class="p-cap">${c.s8.caps[1]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s8.note}</p>
        `
      },
      // 9. Chapter 2: p10, p11
      {
        theme: 'theme-esp',
        duration: 9000,
        html: `
          <div>
            <div class="eyebrow anim d1">🇪🇸 ${c.s9.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s9.title}</h2>
            <div class="flight-pill anim d2">
              <span class="flight-code">${c.s9.from}</span>
              <div class="flight-line"><span>${c.s9.flightTag}</span></div>
              <span class="flight-code">${c.s9.to}</span>
            </div>
          </div>
          <div class="duo-grid anim d3">
            <div class="p-card">${imgTag('p10', '50% 50%')}<span class="p-cap">${c.s9.caps[0]}</span></div>
            <div class="p-card">${imgTag('p11', '50% 45%')}<span class="p-cap">${c.s9.caps[1]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s9.note}</p>
        `
      },
      // 10. Pets: p12 & p21
      {
        theme: 'theme-cats',
        duration: 9000,
        html: `
          <div>
            <div class="eyebrow anim d1">🐾 ${c.s10.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s10.title}</h2>
          </div>
          <div class="duo-cols anim d3">
            <div class="cat-card">
              ${imgTag('p12', '50% 38%')}
              <div class="cat-info">
                <div class="cat-rank">#1 TOP ARTISTA</div>
                <div class="cat-name">${c.s10.pet1Name}</div>
                <div class="cat-role">${c.s10.pet1Role}</div>
              </div>
            </div>
            <div class="cat-card">
              ${imgTag('p21', '50% 26%')}
              <div class="cat-info">
                <div class="cat-rank">#1 TOP ARTISTA</div>
                <div class="cat-name">${c.s10.pet2Name}</div>
                <div class="cat-role">${c.s10.pet2Role}</div>
              </div>
            </div>
          </div>
          <p class="footer-note anim d4">${c.s10.note}</p>
        `
      },
      // 11. October: p13, p14, p15
      {
        theme: 'theme-autumn',
        duration: 9000,
        html: `
          <div>
            <div class="eyebrow anim d1">🎃 ${c.s11.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s11.title}</h2>
          </div>
          <div class="polaroid-grid-3 tall-left anim d3">
            <div class="p-card">${imgTag('p14', '50% 18%')}<span class="p-cap">${c.s11.caps[0]}</span></div>
            <div class="p-card">${imgTag('p13', '50% 45%')}<span class="p-cap">${c.s11.caps[1]}</span></div>
            <div class="p-card">${imgTag('p15', '50% 28%')}<span class="p-cap">${c.s11.caps[2]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s11.note}</p>
        `
      },
      // 12. November: p16, p18, p19
      {
        theme: 'theme-nov',
        duration: 9000,
        html: `
          <div>
            <div class="eyebrow anim d1">🧉 ${c.s12.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s12.title}</h2>
          </div>
          <div class="polaroid-grid-3 anim d3">
            <div class="p-card">${imgTag('p16', '50% 34%')}<span class="p-cap">${c.s12.caps[0]}</span></div>
            <div class="p-card">${imgTag('p18', '50% 32%')}<span class="p-cap">${c.s12.caps[1]}</span></div>
            <div class="p-card">${imgTag('p19', '50% 40%')}<span class="p-cap">${c.s12.caps[2]}</span></div>
          </div>
          <p class="footer-note anim d4">${c.s12.note}</p>
        `
      },
      // 13. Song of the year: p20
      {
        theme: 'theme-song',
        duration: 9500,
        html: `
          <div>
            <div class="eyebrow anim d1">🎵 ${c.s13.eyebrow}</div>
            <h2 class="title-lg anim d2">${c.s13.title}</h2>
          </div>
          <div class="np-card anim d3">
            <div class="np-art">${imgTag('p20', '50% 28%')}</div>
            <div class="np-meta">
              <div>
                <div class="np-title">${c.s13.song}</div>
                <div class="np-artist">${c.s13.artist}</div>
              </div>
              <div class="np-heart">♥</div>
            </div>
            <div class="np-track"><div class="np-fill" id="npFill"></div></div>
            <div class="np-times">
              <span id="npCur">0:00</span>
              <span id="npDur">3:14</span>
            </div>
          </div>
          <p class="footer-note anim d4">${c.s13.note}</p>
        `
      },
      // 14. Final letter
      {
        theme: 'theme-final',
        isFinal: true,
        duration: 9999999,
        html: `
          ${imgTag('p20', '50% 30%', '', 'bg-photo')}
          <div class="bg-scrim soft"></div>
          <div class="eyebrow anim d1">🎄 ${c.s14.eyebrow}</div>
          <div class="final-card anim d2">
            <h2 class="title-lg">${c.s14.title}</h2>
            <p class="letter-text">${c.s14.letter}</p>
            <div class="letter-sign">${c.s14.sign}</div>
            <div class="final-actions">
              <button type="button" class="btn-love" id="loveBtn">❤️ Te amo</button>
              <button type="button" class="btn-replay" id="replayBtn">↻ Repetir</button>
            </div>
          </div>
          <div class="footer-note anim d3">${c.s14.footer}</div>
        `
      }
    ];

    progressBar.innerHTML = '';
    slidesViewport.innerHTML = '';
    slideEls = [];
    progFills = [];

    slides.forEach((s, i) => {
      const seg = document.createElement('div');
      seg.className = 'prog-seg';
      const fill = document.createElement('div');
      fill.className = 'prog-fill';
      seg.appendChild(fill);
      progressBar.appendChild(seg);
      progFills.push(fill);

      const el = document.createElement('article');
      el.className = `slide ${s.theme} ${s.isFinal ? 'is-final' : ''}`;
      el.innerHTML = s.html;
      slidesViewport.appendChild(el);
      slideEls.push(el);
    });

    // Wire final buttons
    const loveBtn = document.getElementById('loveBtn');
    const replayBtn = document.getElementById('replayBtn');
    if (loveBtn) {
      loveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        loveCount++;
        loveBtn.textContent = `❤️ Te amo ×${loveCount}`;
        spawnHearts(26);
      });
    }
    if (replayBtn) {
      replayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (bgAudio.src) {
          bgAudio.currentTime = 0;
          if (!isMuted) bgAudio.play().catch(() => {});
        }
        goToSlide(0);
      });
    }
  }

  function animateCounters(slideEl) {
    slideEl.querySelectorAll('[data-count]').forEach((el) => {
      const target = parseInt(el.dataset.count, 10);
      const dur = target > 1000 ? 1300 : 750;
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased).toLocaleString('es-ES');
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function goToSlide(idx) {
    if (idx < 0) idx = 0;
    if (idx >= slides.length) idx = slides.length - 1;
    current = idx;
    elapsed = 0;

    slideEls.forEach((el, i) => {
      el.classList.toggle('active', i === current);
    });

    progFills.forEach((fill, i) => {
      const seg = fill.parentElement;
      if (i < current) {
        seg.classList.add('done');
        fill.style.width = '100%';
      } else if (i > current) {
        seg.classList.remove('done');
        fill.style.width = '0%';
      } else {
        seg.classList.remove('done');
        fill.style.width = slides[current].isFinal ? '100%' : '0%';
      }
    });

    // On final slide, disable next tap zone so buttons are effortless to click
    tapNext.style.pointerEvents = slides[current].isFinal ? 'none' : 'auto';
    tapPrev.style.pointerEvents = 'auto';

    animateCounters(slideEls[current]);

    if (current > 0 && !hintHidden) {
      hintHidden = true;
      slideHint.classList.add('fade-out');
    }

    if (slides[current].isFinal) {
      spawnHearts(20);
      slideHint.classList.add('fade-out');
    }
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function tick(now) {
    const dt = now - lastTick;
    lastTick = now;

    if (!isPaused && slides[current] && !slides[current].isFinal) {
      elapsed += dt;
      const pct = Math.min(100, (elapsed / slides[current].duration) * 100);
      progFills[current].style.width = pct + '%';
      if (elapsed >= slides[current].duration) {
        goToSlide(current + 1);
      }
    }

    // Update Now Playing bar if present
    const npFill = document.getElementById('npFill');
    if (npFill && bgAudio.duration) {
      npFill.style.width = (bgAudio.currentTime / bgAudio.duration) * 100 + '%';
      const curEl = document.getElementById('npCur');
      const durEl = document.getElementById('npDur');
      if (curEl) curEl.textContent = fmtTime(bgAudio.currentTime);
      if (durEl) durEl.textContent = fmtTime(bgAudio.duration);
    }

    updateFx();
    rafId = requestAnimationFrame(tick);
  }

  // Tap & hold navigation
  function bindTap(el, dir) {
    let downX = 0;
    const onDown = (e) => {
      downX = e.clientX;
      wasHold = false;
      holdTimer = setTimeout(() => {
        wasHold = true;
        setPaused(true);
      }, 220);
    };
    const onUp = (e) => {
      clearTimeout(holdTimer);
      if (wasHold) {
        setPaused(false);
        wasHold = false;
      } else if (Math.abs(e.clientX - downX) < 30) {
        goToSlide(current + dir);
      }
    };
    const onCancel = () => {
      clearTimeout(holdTimer);
      if (wasHold) { setPaused(false); wasHold = false; }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('pointerleave', onCancel);
  }

  bindTap(tapPrev, -1);
  bindTap(tapNext, 1);

  // Keyboard support
  window.addEventListener('keydown', (e) => {
    if (storiesScreen.classList.contains('hidden')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') goToSlide(current + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') goToSlide(current - 1);
    else if (e.key === ' ') { e.preventDefault(); setPaused(!isPaused); }
  });

  // Swipe support
  let touchStartX = 0;
  storiesScreen.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0].clientX;
  }, { passive: true });
  storiesScreen.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 55) {
      if (dx < 0) goToSlide(current + 1);
      else goToSlide(current - 1);
    }
  }, { passive: true });

  // Heart / sparkle confetti canvas
  let ctx = null;
  let particles = [];
  function initFxCanvas() {
    const rect = storiesScreen.getBoundingClientRect();
    fxCanvas.width = rect.width * devicePixelRatio;
    fxCanvas.height = rect.height * devicePixelRatio;
    ctx = fxCanvas.getContext('2d');
    ctx.scale(devicePixelRatio, devicePixelRatio);
  }
  window.addEventListener('resize', () => {
    if (!storiesScreen.classList.contains('hidden')) initFxCanvas();
  });

  function spawnHearts(n) {
    if (!ctx) return;
    const w = storiesScreen.clientWidth;
    const h = storiesScreen.clientHeight;
    const icons = ['❤️', '💖', '✨', '💛', '🤍'];
    for (let i = 0; i < n; i++) {
      particles.push({
        x: w * (0.2 + Math.random() * 0.6),
        y: h * (0.65 + Math.random() * 0.25),
        vx: (Math.random() - 0.5) * 3.8,
        vy: -(3.2 + Math.random() * 5.2),
        size: 16 + Math.random() * 14,
        alpha: 1,
        rot: (Math.random() - 0.5) * 0.5,
        icon: icons[Math.floor(Math.random() * icons.length)]
      });
    }
  }

  function updateFx() {
    if (!ctx || particles.length === 0) return;
    const w = storiesScreen.clientWidth;
    const h = storiesScreen.clientHeight;
    ctx.clearRect(0, 0, w, h);
    particles = particles.filter((p) => p.alpha > 0.02);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.07;
      p.alpha -= 0.011;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.font = `${p.size}px serif`;
      ctx.textAlign = 'center';
      ctx.fillText(p.icon, 0, 0);
      ctx.restore();
    }
  }
})();
