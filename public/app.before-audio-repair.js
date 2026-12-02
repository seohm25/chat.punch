(async () => {
    const $ = (id) => document.getElementById(id);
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
    function render(target, cards) {
      const fragment = document.createDocumentFragment();
      for (const id of cards) {
        if (id < 0) {
          const space = document.createElement('span');
          space.className = id === -2 ? 'newline' : 'space';
          fragment.append(space);
          continue;
        }
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '-25 -1550 200 2000');
        svg.setAttribute('aria-hidden', 'true');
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
          svg.append(r);
        }
        fragment.append(svg);
      }
      target.replaceChildren(fragment);
    }
    async function audioOn() {
      if (!ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw new Error('Audio unavailable');
        ctx = new Audio();
        master = ctx.createGain();
        master.gain.value = (9.6 * Number($('volume').value)) / 70;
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
      await ctx.resume();
      soundEnabled = true;
      $('sound').textContent = 'Mute';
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
      if (soundEnabled) {
        soundMuted = true;
        soundEnabled = false;
        for (const v of voices) {
          v.gain.gain.cancelScheduledValues(ctx.currentTime);
          v.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        }
        $('sound').textContent = 'Sound on';
        $('sound').setAttribute('aria-pressed', 'false');
      } else
        try {
          soundMuted = false;
          await audioOn();
        } catch {
          $('notice').textContent = 'Your browser could not enable audio.';
        }
    });
    $('volume').addEventListener('input', () => {
      if (master)
        master.gain.setTargetAtTime(
          (9.6 * Number($('volume').value)) / 70,
          ctx.currentTime,
          0.02,
        );
    });
    function connection(text, on) {
      $('connection').textContent = text;
      $('lamp').classList.toggle('online', on);
    }
    function presence(slots, peers = []) {
      peerName = peers.find((p) => p.slot !== slot)?.name || '';
      $('partner').textContent = peerName || 'Conversation';
      const other = slots.some((s) => s !== slot);
      $('peer-status').textContent = other ? 'Online' : 'Offline';
      $('notice').textContent = '';
      if (!other) {
        $('their-card').replaceChildren();
        $('live-draft').hidden = true;
      }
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
          const peer = result.peers.find((p) => p.slot !== slot);
          render($('their-card'), peer?.cards || []);
          $('live-draft').hidden = !peer?.cards.length;
          $('messages').replaceChildren();
          for (const m of result.messages || []) appendMessage(m);
          presence(
            result.peers.map((p) => p.slot),
            result.peers,
          );
          queueSend(null);
          $('typing').focus();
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
      if (!smallWindow) {
        const url = new URL(location.href);
        url.search = '?room=' + encodeURIComponent(roomCode) + '&window=1';
        url.hash = new URLSearchParams({ name: username }).toString();
        const popup = window.open(
          url.href,
          '_blank',
          'popup,width=360,height=600,resizable=yes,scrollbars=yes',
        );
        if (popup) {
          popup.opener = null;
          $('join').textContent = 'Open chat';
          return;
        }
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
      render($('their-card'), data.cards);
      $('live-draft').hidden = !data.cards.length;
      $('empty').hidden = !!$('messages').children.length || !!data.cards.length;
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
    $('typing').addEventListener('input', (e) => {
      const value = $('typing').value;
      ownCards = encode(value);
      render($('my-card'), ownCards);
      const inserted = insertion(lastValue, value);
      lastValue = value;
      const last = Array.from(inserted)
        .filter((c) => lookup[c] !== undefined)
        .at(-1);
      const played = !e.isComposing && last !== undefined ? lookup[last] : null;
      if (played !== null && !soundMuted) {
        audioOn()
          .then(() => {
            if (!soundMuted) chirp(played);
          })
          .catch(() => {
            $('notice').textContent = 'Click sound on to enable audio.';
          });
      }
      queueSend(played);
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
        $('copy').textContent = 'Copied';
        setTimeout(() => ($('copy').textContent = 'Invite'), 1800);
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
    $('compose').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!joined || sending || !ownCards.some((c) => c >= 0)) return;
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
          $('typing').value = '';
          lastValue = '';
          ownCards = [];
          render($('my-card'), []);
          $('typing').focus();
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
  