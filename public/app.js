(async () => {
    const $ = (id) => document.getElementById(id);
    function fitViewport() {
      const v = window.visualViewport;
      const height = v ? v.height : window.innerHeight;
      document.documentElement.style.setProperty('--app-height', height + 'px');
      document.documentElement.style.setProperty(
        '--viewport-top',
        (v ? v.offsetTop : 0) + 'px',
      );
      document.body.classList.toggle(
        'keyboard-open',
        document.activeElement?.id === 'typing' &&
          height < window.innerHeight - 100,
      );
      const conversation = document.getElementById('conversation');
      if (conversation && document.activeElement?.id === 'typing') {
        requestAnimationFrame(() => {
          conversation.scrollTop = conversation.scrollHeight;
        });
      }
    }
    fitViewport();
    window.visualViewport?.addEventListener('resize', fitViewport);
    window.visualViewport?.addEventListener('scroll', fitViewport);
    window.addEventListener('resize', fitViewport);
    document.addEventListener('focusin', fitViewport);
    document.addEventListener('focusout', () =>
      requestAnimationFrame(fitViewport),
    );
  
    const { lookup, shapes } = await fetch('/glyphs.json').then((r) => r.json());
    const socket = io(),
      params = new URLSearchParams(location.search);
    const roomCode =
      params.get('room') || 'birds-' + Math.random().toString(36).slice(2, 8);
    const smallWindow = params.get('window') === '1';
    const entryName =
      new URLSearchParams(location.hash.slice(1)).get('name') || '';
    let username = entryName.slice(0, 24),
      peerName = '',
      soundMuted = false;
    let room = null,
      slot = null,
      joined = false,
      ownCards = [],
      pending = null,
      flushTimer = null,
      lastValue = '',
      soundEnabled = false,
      ctx,
      master,
      voices = [],
      voiceIndex = 0,
      joinInFlight = false,
      sending = false;
    const gaps = shapes.map((s) => s.gap),
      min = Math.min(...gaps),
      max = Math.max(...gaps);
    const pitch = (id) => 480 + (1700 * (shapes[id].gap - min)) / (max - min);
    // The title cycles independently of the message Decode button and audio.
    const brand = document.querySelector('.brand');
    const decodeGlyphCenters = {
      a: [75.0, -984.5],
      b: [75.0, -851.5],
      c: [75.0, -684.0],
      d: [75.0, -551.5],
      e: [75.0, -384.0],
      f: [75.0, -252.5],
      g: [75.0, -68.5],
      h: [75.0, 47.5],
      i: [75.0, 197.5],
      j: [75.0, -986.0],
      k: [75.0, -852.5],
      l: [75.0, -702.5],
      m: [75.0, -535.0],
      n: [75.0, -385.0],
      o: [75.0, -234.0],
      p: [75.0, -69.0],
      q: [75.0, 81.0],
      r: [75.0, 215.0],
      s: [75.0, -834.0],
      t: [75.0, -694.5],
      u: [75.0, -533.0],
      v: [75.0, -383.0],
      w: [75.0, -233.0],
      x: [75.0, -84.0],
      y: [75.0, 82.5],
      z: [75.0, 216.0],
      A: [75.0, -1451.0],
      B: [75.0, -1450.0],
      C: [75.0, -1450.0],
      D: [75.0, -1450.0],
      E: [75.0, -1450.0],
      F: [75.0, -1450.0],
      G: [75.0, -1450.0],
      H: [75.0, -1450.0],
      I: [75.0, -1450.0],
      J: [75.0, -1299.0],
      K: [75.0, -1300.0],
      L: [75.0, -1300.0],
      M: [75.0, -1300.0],
      N: [75.0, -1299.0],
      O: [75.0, -1300.0],
      P: [75.0, -1300.0],
      Q: [75.0, -1286.0],
      R: [75.0, -1300.0],
      S: [75.0, -1150.0],
      T: [75.0, -1150.0],
      U: [75.0, -1149.0],
      V: [75.0, -1149.0],
      W: [75.0, -1149.0],
      X: [75.0, -1150.0],
      Y: [75.0, -1150.0],
      Z: [75.0, -1150.0],
      '.': [75.0, -656.0],
      ',': [75.0, -495.0],
      '!': [75.0, -700.0],
      '?': [75.0, -550.0],
      '*': [290.5, -732.5],
    };
    function enlargeDecodeGlyph(text, letter) {
      const [x, y] = decodeGlyphCenters[letter];
      text.setAttribute(
        'transform',
        `translate(${x} ${y}) scale(2) translate(${-x} ${-y})`,
      );
    }
  
    function drawTitle(target, letters, word = 'chat punch') {
      for (const c of word) {
        if (c === ' ') {
          const space = document.createElement('span');
          space.className = 'title-space';
          target.append(space);
          continue;
        }
        if (lookup[c] === undefined) {
          const fallback = document.createElement('span');
          fallback.textContent = c;
          target.append(fallback);
          continue;
        }
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '-125 -1550 400 2000');
        if (letters) {
          const text = document.createElementNS(svg.namespaceURI, 'text');
          text.setAttribute('x', '0');
          text.setAttribute('y', '0');
          text.setAttribute('font-family', 'PunchCardDecode');
          text.setAttribute('font-size', '1000');
          text.setAttribute('fill', 'currentColor');
          enlargeDecodeGlyph(text, c);
          svg.setAttribute('viewBox', '-125 -1550 400 2000');
          text.textContent = c;
          svg.append(text);
        } else {
          for (const [x, y, width, height] of shapes[lookup[c]].boxes) {
            const dot = document.createElementNS(svg.namespaceURI, 'rect');
            for (const [key, value] of Object.entries({
              x,
              y: -y - height,
              width,
              height,
              fill: 'currentColor',
            }))
              dot.setAttribute(key, value);
            const cx = x + width / 2,
              cy = -y - height / 2;
            dot.setAttribute(
              'transform',
              `translate(${cx} ${cy}) scale(2) translate(${-cx} ${-cy})`,
            );
            svg.append(dot);
          }
        }
        target.append(svg);
      }
    }
    drawTitle($('title-punch'), false);
    drawTitle($('title-decode'), true);
    function setMorphLabel(target, word) {
      target.setAttribute('aria-label', word);
      target.classList.add('dot-hover');
      const label = document.createElement('span');
      label.className = 'button-label';
      label.textContent = word;
      const dots = document.createElement('span');
      dots.className = 'button-dots';
      dots.setAttribute('aria-hidden', 'true');
      drawTitle(dots, false, word);
      target.replaceChildren(label, dots);
    }
    setMorphLabel($('copy'), 'Invite');
    setMorphLabel($('decode'), 'Decode');
    setMorphLabel($('sound'), 'Sound on');
    const titleStarted = performance.now();
    setInterval(() => {
      const phase = String(
        Math.floor((performance.now() - titleStarted) / 1000) % 2,
      );
      brand.dataset.phase = phase;
    }, 1000);
    const punctuationGlyphs = {
      '.': [
        {
          path: 'M75 -102C77 -102 79 -101 81 -99C82 -98 83 -96 83 -94C83 -91 82 -89 81 -88C79 -87 77 -86 75 -86C73 -86 71 -87 70 -88C68 -89 67 -91 67 -94C67 -96 68 -98 70 -99C71 -101 73 -102 75 -102Z',
          x: 75.0,
          y: 94.0,
        },
        {
          path: 'M75 648C77 648 79 649 81 651C82 652 83 654 83 656C83 659 82 661 81 662C79 663 77 664 75 664C73 664 71 663 70 662C68 661 67 659 67 656C67 654 68 652 70 651C71 649 73 648 75 648Z',
          x: 75.0,
          y: -656.0,
        },
        {
          path: 'M75 1398C77 1398 79 1399 81 1401C82 1402 83 1404 83 1406C83 1409 82 1411 81 1412C79 1413 77 1414 75 1414C73 1414 71 1413 70 1412C68 1411 67 1409 67 1406C67 1404 68 1402 70 1401C71 1399 73 1398 75 1398Z',
          x: 75.0,
          y: -1406.0,
        },
      ],
      ',': [
        {
          path: 'M64 -122V-125C71 -122 77 -119 81 -114C84 -110 86 -106 86 -101C86 -96 85 -92 82 -89C79 -86 77 -85 74 -85C71 -85 69 -86 67 -87C65 -89 64 -91 64 -94C64 -97 65 -99 66 -100C67 -101 69 -102 72 -102C73 -102 74 -102 75 -101C76 -100 77 -100 78 -100C79 -100 79 -100 79 -101C80 -102 80 -102 80 -103C80 -107 79 -111 76 -114C73 -117 69 -120 64 -122Z',
          x: 75.0,
          y: 105.0,
        },
        {
          path: 'M64 628V625C71 628 77 631 81 636C84 640 86 644 86 649C86 654 85 658 82 661C79 664 77 665 74 665C71 665 69 664 67 663C65 661 64 659 64 656C64 653 65 651 66 650C67 649 69 648 72 648C73 648 74 648 75 649C76 650 77 650 78 650C79 650 79 650 79 649C80 648 80 648 80 647C80 643 79 639 76 636C73 633 69 630 64 628Z',
          x: 75.0,
          y: -645.0,
        },
        {
          path: 'M64 1078V1075C71 1078 77 1081 81 1086C84 1090 86 1094 86 1099C86 1104 85 1108 82 1111C79 1114 77 1115 74 1115C71 1115 69 1114 67 1113C65 1111 64 1109 64 1106C64 1103 65 1101 66 1100C67 1099 69 1098 72 1098C73 1098 74 1098 75 1099C76 1100 77 1100 78 1100C79 1100 79 1100 79 1099C80 1098 80 1098 80 1097C80 1093 79 1089 76 1086C73 1083 69 1080 64 1078Z',
          x: 75.0,
          y: -1095.0,
        },
      ],
      '!': [
        {
          path: 'M75 -102C77 -102 79 -101 81 -99C82 -98 83 -96 83 -94C83 -92 82 -90 81 -88C79 -87 77 -86 75 -86C73 -86 71 -87 70 -88C68 -90 67 -92 67 -94C67 -96 68 -98 70 -99C71 -101 73 -102 75 -102ZM74 -74H76L83 -14V-9C83 -5 82 -2 81 0C80 1 78 2 75 2C73 2 71 1 70 0C68 -2 67 -5 67 -8V-14Z',
          x: 75.0,
          y: 50.0,
        },
        {
          path: 'M75 48C77 48 79 49 81 51C82 52 83 54 83 56C83 58 82 60 81 62C79 63 77 64 75 64C73 64 71 63 70 62C68 60 67 58 67 56C67 54 68 52 70 51C71 49 73 48 75 48ZM74 76H76L83 136V141C83 145 82 148 81 150C80 151 78 152 75 152C73 152 71 151 70 150C68 148 67 145 67 142V136Z',
          x: 75.0,
          y: -100.0,
        },
        {
          path: 'M75 1398C77 1398 79 1399 81 1401C82 1402 83 1404 83 1406C83 1408 82 1410 81 1412C79 1413 77 1414 75 1414C73 1414 71 1413 70 1412C68 1410 67 1408 67 1406C67 1404 68 1402 70 1401C71 1399 73 1398 75 1398ZM74 1426H76L83 1486V1491C83 1495 82 1498 81 1500C80 1501 78 1502 75 1502C73 1502 71 1501 70 1500C68 1498 67 1495 67 1492V1486Z',
          x: 75.0,
          y: -1450.0,
        },
      ],
      '?': [
        {
          path: 'M74 -102C76 -102 78 -101 80 -99C81 -98 82 -96 82 -94C82 -91 81 -89 80 -88C78 -87 76 -86 74 -86C71 -86 69 -87 68 -88C66 -89 65 -91 65 -94C65 -96 66 -98 68 -99C69 -101 71 -102 74 -102ZM72 -76H75C75 -71 76 -66 78 -62C79 -59 84 -53 91 -45C95 -40 98 -36 100 -32C101 -28 102 -24 102 -21C102 -16 100 -11 97 -7C92 -1 85 2 74 2C66 2 60 0 55 -4C50 -9 48 -14 48 -19C48 -22 49 -25 51 -27C52 -29 54 -30 56 -30C58 -30 60 -29 61 -28C62 -27 62 -26 62 -24C62 -23 61 -21 60 -18C58 -15 57 -13 57 -11C57 -9 58 -7 61 -5C64 -3 67 -2 71 -2C76 -2 81 -4 84 -7C87 -11 88 -16 88 -22C88 -25 88 -28 87 -31C86 -34 84 -39 81 -44L74 -61C73 -65 72 -70 72 -76Z',
          x: 75.0,
          y: 50.0,
        },
        {
          path: 'M74 48C76 48 78 49 80 51C81 52 82 54 82 56C82 59 81 61 80 62C78 63 76 64 74 64C71 64 69 63 68 62C66 61 65 59 65 56C65 54 66 52 68 51C69 49 71 48 74 48ZM72 74H75C75 79 76 84 78 88C79 91 84 97 91 105C95 110 98 114 100 118C101 122 102 126 102 129C102 134 100 139 97 143C92 149 85 152 74 152C66 152 60 150 55 146C50 141 48 136 48 131C48 128 49 125 51 123C52 121 54 120 56 120C58 120 60 121 61 122C62 123 62 124 62 126C62 127 61 129 60 132C58 135 57 137 57 139C57 141 58 143 61 145C64 147 67 148 71 148C76 148 81 146 84 143C87 139 88 134 88 128C88 125 88 122 87 119C86 116 84 111 81 106L74 89C73 85 72 80 72 74Z',
          x: 75.0,
          y: -100.0,
        },
        {
          path: 'M74 1098C76 1098 78 1099 80 1101C81 1102 82 1104 82 1106C82 1109 81 1111 80 1112C78 1113 76 1114 74 1114C71 1114 69 1113 68 1112C66 1111 65 1109 65 1106C65 1104 66 1102 68 1101C69 1099 71 1098 74 1098ZM72 1124H75C75 1129 76 1134 78 1138C79 1141 84 1147 91 1155C95 1160 98 1164 100 1168C101 1172 102 1176 102 1179C102 1184 100 1189 97 1193C92 1199 85 1202 74 1202C66 1202 60 1200 55 1196C50 1191 48 1186 48 1181C48 1178 49 1175 51 1173C52 1171 54 1170 56 1170C58 1170 60 1171 61 1172C62 1173 62 1174 62 1176C62 1177 61 1179 60 1182C58 1185 57 1187 57 1189C57 1191 58 1193 61 1195C64 1197 67 1198 71 1198C76 1198 81 1196 84 1193C87 1189 88 1184 88 1178C88 1175 88 1172 87 1169C86 1166 84 1161 81 1156L74 1139C73 1135 72 1130 72 1124Z',
          x: 75.0,
          y: -1150.0,
        },
      ],
      '*': [
        {
          path: 'M291 698C296 698 299 704 294 719C293 723 292 727 292 730C295 727 298 725 300 722C308 714 311 712 314 712C320 712 328 724 304 729C300 730 297 731 294 732C297 733 300 735 304 736C319 739 321 742 321 746C321 749 318 752 314 752C311 752 308 751 300 742C298 739 295 737 292 736C293 743 297 751 297 758C297 763 294 767 291 767C287 767 284 763 284 758C284 756 285 752 287 747C288 743 288 739 289 736C279 740 276 752 266 752C263 752 260 749 260 746C260 743 261 741 264 740C265 739 269 737 276 736C281 735 284 734 287 732C284 731 280 730 277 729C272 728 268 727 267 726C262 725 260 722 260 719C260 715 263 712 267 712C268 712 270 713 271 714C273 715 276 718 281 722C283 725 286 727 289 730C286 717 284 714 284 706C284 701 287 698 291 698Z',
          x: 290.5,
          y: -732.5,
        },
      ],
    };
    const idToChar = {
      0: 'a',
      1: 'b',
      2: 'c',
      3: 'd',
      4: 'e',
      5: 'f',
      6: 'g',
      7: 'h',
      8: 'i',
      9: 'j',
      10: 'k',
      11: 'l',
      12: 'm',
      13: 'n',
      14: 'o',
      15: 'p',
      16: 'q',
      17: 'r',
      18: 's',
      19: 't',
      20: 'u',
      21: 'v',
      22: 'w',
      23: 'x',
      24: 'y',
      25: 'z',
      26: 'A',
      27: 'B',
      28: 'C',
      29: 'D',
      30: 'E',
      31: 'F',
      32: 'G',
      33: 'H',
      34: 'I',
      35: 'J',
      36: 'K',
      37: 'L',
      38: 'M',
      39: 'N',
      40: 'O',
      41: 'P',
      42: 'Q',
      43: 'R',
      44: 'S',
      45: 'T',
      46: 'U',
      47: 'V',
      48: 'W',
      49: 'X',
      50: 'Y',
      51: 'Z',
      52: '.',
      53: ',',
      54: '!',
      55: '?',
      56: '*',
    };
    let decodeEnabled = false;
    const renderedCards = new Map();
    function render(target, cards) {
      renderedCards.set(target, cards.slice());
      target.classList.toggle('decoded', decodeEnabled);
      const fragment = document.createDocumentFragment();
      for (const id of cards) {
        if (id < 0) {
          const space = document.createElement('span');
          space.className = id === -2 ? 'newline' : 'space';
          fragment.append(space);
          continue;
        }
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '-125 -1550 400 2000');
        if (decodeEnabled && idToChar[id]) {
          const letter = idToChar[id];
          const cx = decodeGlyphCenters[letter][0];
          svg.setAttribute('viewBox', `${cx - 200} -1550 400 2000`);
          svg.setAttribute('aria-label', letter);
          svg.setAttribute('role', 'img');
          if (punctuationGlyphs[letter]) {
            for (const part of punctuationGlyphs[letter]) {
              const path = document.createElementNS(svg.namespaceURI, 'path');
              path.setAttribute('d', part.path);
              path.setAttribute('fill', 'currentColor');
              path.setAttribute(
                'transform',
                `translate(${part.x} ${part.y}) scale(2) translate(${-part.x} ${-part.y}) scale(1 -1)`,
              );
              svg.append(path);
            }
          } else {
            const text = document.createElementNS(svg.namespaceURI, 'text');
            text.setAttribute('x', '0');
            text.setAttribute('y', '0');
            text.setAttribute('font-family', 'PunchCardDecode');
            text.setAttribute('font-size', '1000');
            text.setAttribute('fill', 'currentColor');
            enlargeDecodeGlyph(text, letter);
            text.textContent = letter;
            svg.append(text);
          }
        } else {
          svg.setAttribute('aria-hidden', 'true');
          if (punctuationGlyphs[idToChar[id]]) {
            const cx = decodeGlyphCenters[idToChar[id]][0];
            svg.setAttribute('viewBox', `${cx - 200} -1550 400 2000`);
          }
          for (const [x, y, w, h] of shapes[id].boxes) {
            const r = document.createElementNS(svg.namespaceURI, 'rect');
            for (const [k, v] of Object.entries({
              x,
              y: -y - h,
              width: w,
              height: h,
              fill: 'currentColor',
            }))
              r.setAttribute(k, v);
            const cx = x + w / 2,
              cy = -y - h / 2;
            r.setAttribute(
              'transform',
              `translate(${cx} ${cy}) scale(2) translate(${-cx} ${-cy})`,
            );
            svg.append(r);
          }
        }
        fragment.append(svg);
      }
      target.replaceChildren(fragment);
    }
    // Toggle Decode without moving focus away from the typing field.
    $('decode').addEventListener('pointerdown', (e) => {
      if (
        e.isPrimary &&
        e.button === 0 &&
        document.activeElement === $('typing')
      ) {
        e.preventDefault();
      }
    });
    $('decode').addEventListener('click', () => {
      decodeEnabled = !decodeEnabled;
      $('decode').setAttribute('aria-pressed', String(decodeEnabled));
      for (const [target, cards] of renderedCards) {
        if (target.isConnected) render(target, cards);
        else renderedCards.delete(target);
      }
      scrollConversation();
    });
    async function audioOn() {
      if (!ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw new Error('Audio unavailable');
        try {
          if (navigator.audioSession) navigator.audioSession.type = 'playback';
        } catch {}
        ctx = new Audio({ latencyHint: 'interactive' });
        master = ctx.createGain();
        master.gain.value = (48 * Number($('volume').value)) / 70;
        master.connect(ctx.destination);
        for (let i = 0; i < 3; i++) {
          const osc = ctx.createOscillator(),
            gain = ctx.createGain(),
            filter = ctx.createBiquadFilter();
          osc.type = i === 1 ? 'triangle' : 'sine';
          filter.type = 'lowpass';
          filter.frequency.value = 3600;
          gain.gain.value = 0;
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(master);
          osc.start();
          voices.push({ osc, gain });
        }
      }
      if (ctx.state !== 'running') {
        const silent = ctx.createBufferSource();
        silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        silent.connect(ctx.destination);
        silent.start(0);
        await ctx.resume();
      }
      if (ctx.state !== 'running') {
        soundEnabled = false;
        setMorphLabel($('sound'), 'Sound on');
        throw new Error('Audio is not active yet.');
      }
      soundEnabled = true;
      setMorphLabel($('sound'), 'Mute');
      $('sound').setAttribute('aria-pressed', 'true');
    }
    function chirp(id) {
      $('pitch').textContent =
        `Received · gap ${shapes[id].gap} · ${Math.round(pitch(id))} Hz`;
      if (!soundEnabled || !ctx || ctx.state !== 'running') return;
      const { osc, gain } = voices[voiceIndex++ % voices.length],
        t = ctx.currentTime;
      const frequency = Math.max(480, Math.min(2180, pitch(id)));
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(0.00001, t);
      gain.gain.linearRampToValueAtTime(0.006, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.00001, t + 0.065);
      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setValueAtTime(frequency, t);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(100, Math.min(3500, frequency * 1.16)),
        t + 0.065,
      );
    }
    $('sound').addEventListener('click', async () => {
      if (soundEnabled && ctx?.state === 'running') {
        soundMuted = true;
        soundEnabled = false;
        for (const v of voices) {
          v.gain.gain.cancelScheduledValues(ctx.currentTime);
          v.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        }
        setMorphLabel($('sound'), 'Sound on');
        $('sound').setAttribute('aria-pressed', 'false');
      } else
        try {
          soundMuted = false;
          await audioOn();
          chirp(lookup.j);
        } catch {
          $('notice').textContent = 'Your browser could not enable audio.';
        }
    });
    $('volume').addEventListener('input', () => {
      if (master)
        master.gain.setTargetAtTime(
          (48 * Number($('volume').value)) / 70,
          ctx.currentTime,
          0.02,
        );
    });
    function connection(text, on) {
      $('connection').textContent = text;
      $('lamp').classList.toggle('online', on);
    }
    const peerNames = new Map();
    const liveDrafts = new Map();
    function renderLiveDraft(data) {
      if (data.slot === slot) return;
      if (!data.cards.length) {
        liveDrafts.get(data.slot)?.row.remove();
        liveDrafts.delete(data.slot);
      } else {
        let draft = liveDrafts.get(data.slot);
        if (!draft) {
          const row = document.createElement('div'),
            label = document.createElement('div');
          label.className = 'message-label';
          row.append(label);
          $('live-draft').append(row);
          draft = { row, label };
          liveDrafts.set(data.slot, draft);
        }
        draft.label.textContent =
          (peerNames.get(data.slot) || 'Guest') + ' is typing...';
      }
      $('live-draft').hidden = !liveDrafts.size;
      $('empty').hidden = !!$('messages').children.length || !!liveDrafts.size;
    }
    function presence(slots, peers = []) {
      peerNames.clear();
      for (const p of peers) peerNames.set(p.slot, p.name);
      peerName = peers
        .filter((p) => p.slot !== slot)
        .map((p) => p.name)
        .join(', ');
      $('partner').textContent = peerName || 'Conversation';
      $('peer-status').textContent = slots.length + '/30 online';
      $('notice').textContent = '';
      for (const id of liveDrafts.keys())
        if (!slots.includes(id)) renderLiveDraft({ slot: id, cards: [] });
    }
    function joinRoom(id) {
      if (joinInFlight || !socket.connected) return;
      joinInFlight = true;
      $('join').disabled = true;
      socket
        .timeout(5000)
        .emit('join-room', { room: id, name: username }, (err, result) => {
          joinInFlight = false;
          $('join').disabled = false;
          if (err || !result?.ok) {
            $('join-error').textContent =
              result?.error || 'Could not join. Try again.';
            if (room) $('notice').textContent = $('join-error').textContent;
            return;
          }
          room = id;
          slot = result.slot;
          joined = true;
          $('lobby').hidden = true;
          document.body.classList.remove('at-lobby');
          $('chat').hidden = false;
          $('room-name').textContent = room;
          $('you').textContent = username;
          history.replaceState(
            null,
            '',
            '?room=' +
              encodeURIComponent(room) +
              (smallWindow ? '&window=1' : ''),
          );
          $('live-draft').replaceChildren();
          liveDrafts.clear();
          $('messages').replaceChildren();
          for (const m of result.messages || []) appendMessage(m);
          presence(
            result.peers.map((p) => p.slot),
            result.peers,
          );
          for (const p of result.peers) if (p.slot !== slot) renderLiveDraft(p);
          queueSend(null);
        });
    }
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      $('join-error').textContent = '';
      username = $('username').value.trim();
      if (!username) {
        $('username').focus();
        return;
      }
      audioOn().catch(() => {});
      joinRoom(roomCode);
    });
    socket.on('connect', () => {
      connection('connected', true);
      if (room) joinRoom(room);
      else if (entryName) {
        $('username').value = username;
        joinRoom(roomCode);
      }
    });
    socket.on('disconnect', () => {
      joined = false;
      connection('reconnecting…', false);
      $('peer-status').textContent = 'Offline';
      $('notice').textContent = 'Connection lost. Rejoining automatically…';
    });
    socket.on('presence', (data) => {
      if (slot) presence(data.slots, data.peers);
    });
    socket.on('card-update', (data) => {
      if (data.slot === slot) return;
      renderLiveDraft(data);
      scrollConversation();
      if (data.play !== null) chirp(data.play);
    });
    function encode(text) {
      return Array.from(text).map((c) => (c === '\n' ? -2 : (lookup[c] ?? -1)));
    }
    function insertion(before, after) {
      let start = 0;
      while (
        start < before.length &&
        start < after.length &&
        before[start] === after[start]
      )
        start++;
      let a = before.length,
        b = after.length;
      while (a > start && b > start && before[a - 1] === after[b - 1]) {
        a--;
        b--;
      }
      return after.slice(start, b);
    }
    function queueSend(play) {
      pending = { cards: ownCards.slice(), play };
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        if (!joined || !pending) return;
        const payload = pending;
        pending = null;
        socket.timeout(4000).emit('card-update', payload, (err, response) => {
          if (err || !response?.ok) {
            $('notice').textContent = 'Update not delivered. Retrying…';
            if (!pending) pending = payload;
            if (!flushTimer)
              flushTimer = setTimeout(() => {
                flushTimer = null;
                if (pending) queueSend(pending.play);
              }, 150);
          }
        });
      }, 35);
    }
    function handleTyping(e = {}) {
      const value = $('typing').value;
      ownCards = encode(value);
      render($('my-card'), ownCards);
      if (e.isComposing) {
        queueSend(null);
        return;
      }
      const inserted = insertion(lastValue, value);
      lastValue = value;
      const last = Array.from(inserted)
        .filter((c) => lookup[c] !== undefined)
        .at(-1);
      const played = last !== undefined ? lookup[last] : null;
      if (played !== null && !soundMuted) {
        audioOn()
          .then(() => {
            if (!soundMuted) chirp(played);
          })
          .catch(() => {
            $('notice').textContent = 'Tap Sound on to enable audio.';
          });
      }
      queueSend(played);
    }
    $('typing').addEventListener('input', handleTyping);
    $('typing').addEventListener('focus', () =>
      requestAnimationFrame(() => {
        fitViewport();
        scrollConversation();
      }),
    );
    $('typing').addEventListener('compositionend', () => handleTyping());
    // A popup needs its own interaction to unlock audio; the parent click is not enough.
    document.addEventListener('pointerup', (event) => {
      if (
        event.target.closest?.('#sound') ||
        soundMuted ||
        (ctx?.state === 'running' && soundEnabled)
      )
        return;
      audioOn().catch(() => {
        $('notice').textContent = 'Tap Sound on to enable audio.';
      });
    });
    $('clear').addEventListener('click', () => {
      $('typing').value = '';
      lastValue = '';
      ownCards = [];
      render($('my-card'), []);
      queueSend(null);
      $('typing').focus();
    });
    function inviteURL() {
      const url = new URL(location.href);
      url.search = '?room=' + encodeURIComponent(room || roomCode);
      url.hash = '';
      return url.href;
    }
    $('copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(inviteURL());
        setMorphLabel($('copy'), 'Copied');
        setTimeout(() => setMorphLabel($('copy'), 'Invite'), 1800);
      } catch {
        prompt('Copy this room link:', inviteURL());
      }
    });
    function scrollConversation() {
      const el = $('conversation');
      el.scrollTop = el.scrollHeight;
    }
    function appendMessage(m) {
      if (document.getElementById('message-' + m.id)) return;
      const row = document.createElement('div');
      row.className = 'message';
      row.id = 'message-' + m.id;
      const label = document.createElement('div');
      label.className = 'message-label';
      label.textContent =
        (m.name || (m.slot === slot ? username : peerName) || 'Guest') +
        ' : ' +
        new Date(m.at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
      const card = document.createElement('div');
      card.className = 'card';
      render(card, m.cards);
      row.append(label, card);
      $('messages').append(row);
      $('empty').hidden = true;
      scrollConversation();
    }
    socket.on('message', appendMessage);
    // Keep the textarea focused when Send is tapped, including on mobile Safari.
    $('send').addEventListener('pointerdown', (e) => {
      if (e.isPrimary && e.button === 0) {
        e.preventDefault();
        $('typing').focus({ preventScroll: true });
      }
    });
    $('compose').addEventListener('submit', (e) => {
      e.preventDefault();
      $('typing').focus({ preventScroll: true });
      if (!joined || sending || !ownCards.some((c) => c >= 0)) return;
      const sentValue = $('typing').value;
      sending = true;
      $('send').disabled = true;
      clearTimeout(flushTimer);
      flushTimer = null;
      pending = null;
      socket
        .timeout(5000)
        .emit('send-message', { cards: ownCards.slice() }, (err, result) => {
          sending = false;
          $('send').disabled = false;
          if (err || !result?.ok) {
            $('notice').textContent = 'Message not sent. Please try again.';
            return;
          }
          if ($('typing').value === sentValue) {
            $('typing').value = '';
            lastValue = '';
            ownCards = [];
            render($('my-card'), []);
          }
          fitViewport();
        });
    });
    $('typing').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $('compose').requestSubmit();
      }
    });
    $('second').addEventListener('click', () =>
      window.open(inviteURL(), '_blank', 'popup,width=360,height=600,noopener'),
    );
  })();
  